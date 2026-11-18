/**
 * Probes every Graph metric in the KPI catalog against a real page and reports
 * which names Facebook still accepts.
 *
 * Why this exists: Meta retires and renames Page Insights metrics on its own
 * schedule (`impressions` -> `views` in Nov 2025, a large batch dropped in
 * June 2026). The sync survives that on its own — it isolates a rejected name
 * and falls back to the next candidate — but it cannot tell you that a KPI has
 * run out of candidates and is now silently reading zero. This script does.
 *
 * It only reads: no table is written, no catalog file is edited. The output is
 * a report plus a ready-to-paste FB_INSIGHTS_METRIC_OVERRIDES value.
 *
 *   npm run insights:refresh-metrics
 *   npm run insights:refresh-metrics -- --page=1364602210067585 --json=out.json
 *   npm run insights:refresh-metrics -- --out=overrides.json --delay=300
 *
 * Options:
 *   --page=<id>    Page to probe — our row id or the Facebook page id.
 *                  Default: the active page with the most stored insights.
 *   --level=<l>    Only probe one level: page | post | video.
 *   --delay=<ms>   Pause between Graph calls (default 150) to stay under the
 *                  rate limit.
 *   --json=<path>  Write the full machine-readable result.
 *   --out=<path>   Write just the suggested overrides JSON object.
 *   --quiet        Only print the summary and warnings.
 */
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { Logger } from '@nestjs/common';
import { writeFileSync } from 'fs';
import { AppModule } from '../app.module';
import { TokenEncryptionService } from '../common/crypto/token-encryption.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  FacebookInvalidMetricException,
  FacebookRateLimitException,
} from '../modules/fb-graph/fb-graph.exceptions';
import { FbGraphService } from '../modules/fb-graph/fb-graph.service';
import { InsightsMetricRegistry } from '../modules/insights/insights-metric.registry';
import {
  InsightLevel,
  KpiDefinition,
} from '../modules/insights/insights.types';
import {
  addDays,
  toUnixSeconds,
  toUtcDate,
} from '../modules/insights/insights.util';

type Verdict = 'valid' | 'retired' | 'unknown';

interface MetricProbe {
  metric: string;
  level: InsightLevel;
  period: string;
  verdict: Verdict;
  /** True when Facebook accepted the metric AND returned a datapoint. */
  hasData: boolean;
  note?: string;
}

interface KpiVerdict {
  key: string;
  level: InsightLevel;
  label: string;
  column: string | null;
  /** Candidates in the catalog's declared order, to diff the suggestion against. */
  sources: string[];
  /** Candidates Facebook accepted, in the catalog's own priority order. */
  valid: string[];
  retired: string[];
  unknown: string[];
  /** No candidate left: this KPI now reads zero. */
  dead: boolean;
  /** At least one candidate returned an actual value. */
  hasData: boolean;
}

const LEVELS: InsightLevel[] = ['page', 'post', 'video'];

function arg(name: string): string | undefined {
  const match = process.argv.find((value) => value.startsWith(`--${name}=`));
  return match?.slice(name.length + 3);
}

function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

const BOLD = '\x1b[1m';
const DIM = '\x1b[2m';
const RED = '\x1b[31m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const RESET = '\x1b[0m';

async function main(): Promise<number> {
  const quiet = flag('quiet');
  const delayMs = Number(arg('delay') ?? 150);
  const onlyLevel = arg('level') as InsightLevel | undefined;

  if (onlyLevel && !LEVELS.includes(onlyLevel)) {
    console.error(`--level must be one of: ${LEVELS.join(', ')}`);
    return 2;
  }

  // The script talks to Facebook itself; Nest's own logs would only add noise.
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error'],
  });
  const prisma = app.get(PrismaService);
  const fbGraph = app.get(FbGraphService);
  const registry = app.get(InsightsMetricRegistry);
  const encryption = app.get(TokenEncryptionService);
  const config = app.get(ConfigService);
  Logger.overrideLogger(['error']);

  try {
    const page = await resolvePage(prisma, arg('page'));
    if (!page) {
      console.error(
        'No active Facebook page found. Connect a page first ' +
          '(GET /api/v1/facebook/oauth/authorize), then re-run.',
      );
      return 1;
    }

    if (!page.pageAccessToken) {
      console.error(
        `Page "${page.pageName}" is not linked (Facebook gave no access ` +
          'token for it), so it cannot be probed. Pass --page=<other page>.',
      );
      return 1;
    }
    const token = encryption.decrypt(page.pageAccessToken);
    const version = config.get<string>('facebook.graphApiVersion');

    console.log(
      `${BOLD}Probing KPI catalog against Graph API ${version}${RESET}\n` +
        `  page   : ${page.pageName} (${page.pageId})\n` +
        `  levels : ${onlyLevel ?? LEVELS.join(', ')}\n`,
    );

    // A recent post / video to probe the object-level metrics against. Both
    // are optional: a page with no video simply cannot answer video metrics,
    // which is "unknown", not "retired".
    const until = toUtcDate(new Date());
    const since = addDays(until, -89);
    const [posts, videos] = await Promise.all([
      safely(() =>
        fbGraph.getPagePosts(
          page.pageId,
          token,
          {
            since: toUnixSeconds(since),
            until: toUnixSeconds(addDays(until, 1)),
            limit: 1,
          },
        ),
      ),
      safely(() =>
        fbGraph.getPageVideos(
          page.pageId,
          token,
          {
            since: toUnixSeconds(since),
            until: toUnixSeconds(addDays(until, 1)),
            limit: 1,
          },
        ),
      ),
    ]);

    const postId = posts?.[0]?.id;
    const videoId = videos?.[0]?.id;
    console.log(
      `  post   : ${postId ?? `${YELLOW}none in the last 90 days${RESET}`}\n` +
        `  video  : ${videoId ?? `${YELLOW}none in the last 90 days${RESET}`}\n`,
    );

    // Probe each distinct metric once, even when several KPIs share it.
    const definitions = registry
      .all()
      .filter((definition) => !onlyLevel || definition.level === onlyLevel);
    const probes = new Map<string, MetricProbe>();

    for (const definition of definitions) {
      for (const source of definition.sources) {
        const period = source.period ?? 'day';
        const key = `${definition.level}|${source.metric}|${period}`;
        if (probes.has(key)) {
          continue;
        }

        const probe = await probeMetric(
          fbGraph,
          definition.level,
          source.metric,
          period,
          { page, token, postId, videoId, since, until },
        );
        probes.set(key, probe);

        if (!quiet) {
          printProbe(probe);
        }
        if (delayMs > 0) {
          await sleep(delayMs);
        }
      }
    }

    const verdicts = definitions.map((definition) =>
      judgeKpi(definition, probes),
    );
    report(verdicts, [...probes.values()], Boolean(videoId));

    const overrides = buildOverrides(verdicts);
    printOverrides(overrides);

    const jsonPath = arg('json');
    if (jsonPath) {
      writeFileSync(
        jsonPath,
        JSON.stringify(
          {
            probedAt: new Date().toISOString(),
            graphApiVersion: version,
            page: { id: page.id, pageId: page.pageId, name: page.pageName },
            probes: [...probes.values()],
            kpis: verdicts,
            suggestedOverrides: overrides,
          },
          null,
          2,
        ),
      );
      console.log(`\nFull result written to ${jsonPath}`);
    }

    const outPath = arg('out');
    if (outPath) {
      writeFileSync(outPath, JSON.stringify(overrides, null, 2));
      console.log(`Suggested overrides written to ${outPath}`);
    }

    // Non-zero exit when a KPI lost every candidate, so CI can alert on it.
    return verdicts.some((verdict) => verdict.dead) ? 3 : 0;
  } finally {
    await app.close();
  }
}

// ---------------------------------------------------------------------------

async function resolvePage(prisma: PrismaService, wanted?: string) {
  if (wanted) {
    const page = await prisma.facebookPage.findFirst({
      where: { OR: [{ id: wanted }, { pageId: wanted }] },
    });
    if (!page) {
      throw new Error(`No page matches "${wanted}"`);
    }
    return page;
  }

  // Prefer the page that already has the most insight rows: it is the one
  // most likely to return real values, which makes `hasData` meaningful.
  const busiest = await prisma.pageInsightMetric.groupBy({
    by: ['pageId'],
    _count: { _all: true },
    orderBy: { _count: { pageId: 'desc' } },
    take: 1,
  });

  if (busiest.length > 0) {
    const page = await prisma.facebookPage.findFirst({
      where: { id: busiest[0].pageId, isActive: true },
    });
    if (page) {
      return page;
    }
  }

  return prisma.facebookPage.findFirst({
    where: { isActive: true, pageAccessToken: { not: null } },
    orderBy: { createdAt: 'asc' },
  });
}

async function probeMetric(
  fbGraph: FbGraphService,
  level: InsightLevel,
  metric: string,
  period: string,
  context: {
    page: { id: string; pageId: string };
    token: string;
    postId?: string;
    videoId?: string;
    since: Date;
    until: Date;
  },
): Promise<MetricProbe> {
  const base = { metric, level, period, hasData: false };

  const objectId =
    level === 'page'
      ? context.page.pageId
      : level === 'post'
        ? context.postId
        : context.videoId;

  if (!objectId) {
    return {
      ...base,
      verdict: 'unknown',
      note: `no ${level} available on this page to probe against`,
    };
  }

  try {
    const entries =
      level === 'page'
        ? await fbGraph.getPageInsights(
            objectId,
            context.token,
            {
              metrics: [metric],
              period,
              since: toUnixSeconds(context.since),
              until: toUnixSeconds(addDays(context.until, 1)),
            },
          )
        : await fbGraph.getObjectInsights(
            objectId,
            context.token,
            [metric],
          );

    // Accepted. Whether a datapoint came back is a property of the page (a
    // page under Facebook's reporting threshold returns an empty array for
    // every valid metric), so it is reported separately.
    const hasData = entries.some((entry) =>
      (entry.values ?? []).some(
        (value) => value.value !== null && value.value !== undefined,
      ),
    );
    return { ...base, verdict: 'valid', hasData };
  } catch (error) {
    if (error instanceof FacebookInvalidMetricException) {
      return { ...base, verdict: 'retired', note: error.rawMessage };
    }
    if (error instanceof FacebookRateLimitException) {
      // Retrying here would just burn more quota; stop the run instead.
      throw new Error(
        `Facebook rate limit reached while probing "${metric}". ` +
          'Re-run later, or raise --delay.',
      );
    }
    return {
      ...base,
      verdict: 'unknown',
      note: (error as Error).message,
    };
  }
}

function judgeKpi(
  definition: KpiDefinition,
  probes: Map<string, MetricProbe>,
): KpiVerdict {
  const buckets: Record<Verdict, string[]> = {
    valid: [],
    retired: [],
    unknown: [],
  };
  let hasData = false;

  for (const source of definition.sources) {
    const period = source.period ?? 'day';
    const probe = probes.get(`${definition.level}|${source.metric}|${period}`);
    if (!probe) {
      continue;
    }
    buckets[probe.verdict].push(source.metric);
    hasData = hasData || probe.hasData;
  }

  return {
    key: definition.key,
    level: definition.level,
    label: definition.label,
    column: definition.column ?? null,
    sources: definition.sources.map((source) => source.metric),
    valid: buckets.valid,
    retired: buckets.retired,
    unknown: buckets.unknown,
    // Only call a KPI dead when every candidate was actively rejected —
    // "unknown" (no post to probe, transient error) is not evidence.
    dead: buckets.valid.length === 0 && buckets.unknown.length === 0,
    hasData,
  };
}

/**
 * Suggests an FB_INSIGHTS_METRIC_OVERRIDES value that puts the candidates
 * Facebook still accepts first, keeping the retired ones behind them (so the
 * KPI recovers by itself if Meta brings a metric back).
 *
 * Only KPIs whose order would actually change are included — the point is a
 * minimal patch, not a dump of the whole catalog.
 */
function buildOverrides(
  verdicts: KpiVerdict[],
): Record<string, { sources: Array<{ metric: string }> }> {
  const overrides: Record<string, { sources: Array<{ metric: string }> }> = {};

  for (const verdict of verdicts) {
    if (verdict.valid.length === 0) {
      continue;
    }
    const reordered = [
      ...verdict.valid,
      ...verdict.unknown,
      ...verdict.retired,
    ];
    // Nothing to patch when the catalog's own first candidate already works.
    if (verdict.sources[0] === reordered[0]) {
      continue;
    }
    overrides[`${verdict.level}.${verdict.key}`] = {
      sources: reordered.map((metric) => ({ metric })),
    };
  }

  return overrides;
}

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------

function printProbe(probe: MetricProbe) {
  const mark =
    probe.verdict === 'valid'
      ? `${GREEN}ok     ${RESET}`
      : probe.verdict === 'retired'
        ? `${RED}retired${RESET}`
        : `${YELLOW}unknown${RESET}`;
  const data =
    probe.verdict === 'valid' && !probe.hasData
      ? `${DIM} (no data)${RESET}`
      : '';
  console.log(`  ${mark} ${probe.level.padEnd(5)} ${probe.metric}${data}`);
}

function report(
  verdicts: KpiVerdict[],
  probes: MetricProbe[],
  hasVideo: boolean,
) {
  const counts = {
    valid: probes.filter((probe) => probe.verdict === 'valid').length,
    retired: probes.filter((probe) => probe.verdict === 'retired').length,
    unknown: probes.filter((probe) => probe.verdict === 'unknown').length,
  };

  console.log(
    `\n${BOLD}Metric names${RESET}: ${counts.valid} accepted, ` +
      `${counts.retired} retired, ${counts.unknown} undetermined ` +
      `(${probes.length} probed)`,
  );

  const withData = verdicts.filter((verdict) => verdict.hasData).length;
  console.log(
    `${BOLD}KPIs${RESET}: ${verdicts.length} in catalog, ${withData} returned actual data`,
  );

  const dead = verdicts.filter((verdict) => verdict.dead);
  if (dead.length > 0) {
    console.log(
      `\n${RED}${BOLD}${dead.length} KPI(s) have no working metric left — ` +
        `these now read zero:${RESET}`,
    );
    for (const verdict of dead) {
      console.log(
        `  ${RED}x${RESET} ${verdict.level}.${verdict.key.padEnd(24)} ` +
          `${verdict.label}\n      retired: ${verdict.retired.join(', ')}`,
      );
    }
    console.log(
      `\n  ${DIM}Fix: find a replacement in the Graph API reference, then point\n` +
        '  the KPI at it with FB_INSIGHTS_METRIC_OVERRIDES (no deploy needed),\n' +
        '  or add it to insight-metrics.catalog.ts. Disable a KPI that has no\n' +
        `  replacement at all: {"<level>.<key>":{"disabled":true}}.${RESET}`,
    );
  } else {
    console.log(
      `\n${GREEN}Every KPI still has at least one working metric.${RESET}`,
    );
  }

  const degraded = verdicts.filter(
    (verdict) => !verdict.dead && verdict.retired.length > 0,
  );
  if (degraded.length > 0) {
    console.log(
      `\n${YELLOW}${degraded.length} KPI(s) fell back to a lower-priority metric:${RESET}`,
    );
    for (const verdict of degraded) {
      console.log(
        `  ${YELLOW}!${RESET} ${verdict.level}.${verdict.key.padEnd(24)} ` +
          `using ${verdict.valid[0] ?? '(none)'}${DIM} ` +
          `(retired: ${verdict.retired.join(', ')})${RESET}`,
      );
    }
  }

  const anyAccepted = verdicts.some((verdict) => verdict.valid.length > 0);
  if (withData === 0 && anyAccepted) {
    console.log(
      `\n${YELLOW}Every accepted metric returned an empty result.${RESET}\n` +
        `  ${DIM}That is a property of the page, not of the catalog: Facebook\n` +
        '  serves no insights for pages below its reporting threshold\n' +
        '  (~100 followers). Re-run against a larger page to verify values.' +
        RESET,
    );
  }

  if (!hasVideo) {
    console.log(
      `\n${DIM}Video-level metrics were not probed: this page has no video in\n` +
        `the last 90 days. Re-run against a page that does.${RESET}`,
    );
  }
}

function printOverrides(
  overrides: Record<string, { sources: Array<{ metric: string }> }>,
) {
  if (Object.keys(overrides).length === 0) {
    console.log(
      `\n${BOLD}Suggested overrides${RESET}: none — ` +
        'every KPI already prefers a metric that works.',
    );
    return;
  }

  console.log(
    `\n${BOLD}Suggested overrides${RESET} ` +
      `${DIM}(puts working metrics first; retired ones stay as fallbacks)${RESET}\n`,
  );
  console.log(`FB_INSIGHTS_METRIC_OVERRIDES='${JSON.stringify(overrides)}'`);
  console.log(
    `\n${DIM}This only reorders candidates — the sync already discovers the\n` +
      'same order at runtime. Applying it just saves the one-off rejected\n' +
      `call per metric per 24h.${RESET}`,
  );
}

async function safely<T>(call: () => Promise<T>): Promise<T | undefined> {
  try {
    return await call();
  } catch {
    return undefined;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

main()
  .then((code) => process.exit(code))
  .catch((error: Error) => {
    console.error(`\n${RED}Failed:${RESET} ${error.message}`);
    process.exit(1);
  });
