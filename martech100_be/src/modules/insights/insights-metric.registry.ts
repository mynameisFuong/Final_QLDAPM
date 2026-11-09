import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DEFAULT_KPI_CATALOG } from './insight-metrics.catalog';
import {
  InsightLevel,
  KpiDefinition,
  KpiOverride,
  MetricSource,
} from './insights.types';

/**
 * Owns the KPI catalog at runtime.
 *
 * Two jobs:
 *   1. Merge `FB_INSIGHTS_METRIC_OVERRIDES` over the compiled-in catalog, so
 *      a Graph metric rename is a config change rather than a release.
 *   2. Remember which metric names Facebook rejected, so a retired metric is
 *      asked for once per TTL instead of on every sync — and the next
 *      candidate in the KPI's fallback chain is used in the meantime.
 */
@Injectable()
export class InsightsMetricRegistry implements OnModuleInit {
  private readonly logger = new Logger(InsightsMetricRegistry.name);
  private definitions: KpiDefinition[] = [];
  /**
   * "<pageId>|<metric>" -> epoch ms when it may be retried.
   *
   * Scoped per page on purpose. A rejection is usually version-wide, but it
   * does not have to be: a metric can be refused for one page and served for
   * another (a feature the page does not have, a narrower permission on that
   * page's token). With a single global key, the first page to be refused
   * would silently suppress that metric for every other page until the TTL
   * expired — one page with no data degrading the rest.
   */
  private readonly unsupported = new Map<string, number>();
  private readonly unsupportedTtlMs: number;

  constructor(private readonly configService: ConfigService) {
    this.unsupportedTtlMs =
      this.configService.get<number>('insights.unsupportedMetricTtlHours', 24) *
      60 *
      60 *
      1000;
  }

  onModuleInit() {
    this.definitions = this.buildCatalog();
    this.logger.log(
      `KPI catalog loaded: ${this.definitions.length} active definitions`,
    );
  }

  /** Active KPI definitions for a level, overrides applied. */
  forLevel(level: InsightLevel): KpiDefinition[] {
    return this.definitions.filter(
      (definition) => definition.level === level && !definition.disabled,
    );
  }

  /** The whole catalog — backs `GET /insights/metrics` so no FE hardcoding. */
  all(): KpiDefinition[] {
    return this.definitions;
  }

  /**
   * Graph metric names still worth requesting for `level`, de-duplicated and
   * grouped by period (the page `insights` edge takes one period per call).
   */
  metricsByPeriod(level: InsightLevel, pageId: string): Map<string, string[]> {
    const byPeriod = new Map<string, string[]>();

    for (const definition of this.forLevel(level)) {
      for (const source of this.usableSources(definition, pageId)) {
        const period = source.period ?? 'day';
        const metrics = byPeriod.get(period) ?? [];
        if (!metrics.includes(source.metric)) {
          metrics.push(source.metric);
        }
        byPeriod.set(period, metrics);
      }
    }

    return byPeriod;
  }

  /**
   * Sources of a KPI that are not currently known-unsupported. For a `first`
   * strategy every one of them is still requested: whichever Facebook answers
   * decides the winner, and the order of `sources` is the priority.
   *
   * Returns an empty list when all candidates are blocked — the KPI is then
   * absent until the blocklist TTL expires and the names are retried, which
   * beats hammering Facebook with a request we know it will reject.
   */
  usableSources(definition: KpiDefinition, pageId: string): MetricSource[] {
    return definition.sources.filter(
      (source) => !this.isUnsupported(source.metric, pageId),
    );
  }

  isUnsupported(metric: string, pageId: string): boolean {
    const key = `${pageId}|${metric}`;
    const retryAt = this.unsupported.get(key);
    if (retryAt === undefined) {
      return false;
    }
    if (Date.now() >= retryAt) {
      this.unsupported.delete(key);
      return false;
    }
    return true;
  }

  /** Called by the sync when Facebook answers "invalid metric" for a name. */
  markUnsupported(metric: string, pageId: string): void {
    const key = `${pageId}|${metric}`;
    if (!this.unsupported.has(key)) {
      this.logger.warn(
        `Facebook rejected metric "${metric}" for page ${pageId} — skipping ` +
          `it for that page for the next ${this.unsupportedTtlMs / 3600000}h ` +
          'and falling back to the next candidate in the catalog.',
      );
    }
    this.unsupported.set(key, Date.now() + this.unsupportedTtlMs);
  }

  /**
   * True when `metric` is currently blocklisted for any page at all.
   *
   * The per-page blocklist is what the sync needs; this is for reporting
   * ("is this metric dead?"), where the page does not matter.
   */
  isUnsupportedAnywhere(metric: string): boolean {
    return this.unsupportedMetrics().includes(metric);
  }

  /**
   * Metric names currently blocked for at least one page, for the sync log
   * and the metrics API. Deduplicated across pages.
   */
  unsupportedMetrics(): string[] {
    const now = Date.now();
    const metrics = new Set<string>();
    for (const [key, retryAt] of this.unsupported) {
      if (retryAt > now) {
        metrics.add(key.slice(key.indexOf('|') + 1));
      }
    }
    return [...metrics];
  }

  // -------------------------------------------------------------------------

  private buildCatalog(): KpiDefinition[] {
    const overrides = this.parseOverrides();
    if (Object.keys(overrides).length > 0) {
      this.logger.log(
        `Applying ${Object.keys(overrides).length} KPI override(s) from ` +
          'FB_INSIGHTS_METRIC_OVERRIDES',
      );
    }

    const merged = DEFAULT_KPI_CATALOG.map((definition) => {
      const override = overrides[`${definition.level}.${definition.key}`];
      if (!override) {
        return definition;
      }
      return {
        ...definition,
        ...(override.label ? { label: override.label } : {}),
        ...(override.sources?.length ? { sources: override.sources } : {}),
        ...(override.strategy ? { strategy: override.strategy } : {}),
        ...(override.divisor ? { divisor: override.divisor } : {}),
        ...(override.column !== undefined
          ? { column: override.column ?? undefined }
          : {}),
        ...(override.disabled !== undefined
          ? { disabled: override.disabled }
          : {}),
      } satisfies KpiDefinition;
    });

    // Overrides may also introduce a KPI the compiled catalog does not know,
    // as long as the key carries enough to be requestable.
    for (const [key, override] of Object.entries(overrides)) {
      const [level, kpiKey] = key.split('.');
      const exists = merged.some(
        (definition) => definition.level === level && definition.key === kpiKey,
      );
      if (exists || !override.sources?.length) {
        continue;
      }
      merged.push({
        key: kpiKey,
        label: override.label ?? kpiKey,
        group: 'engagement',
        level: level as InsightLevel,
        sources: override.sources,
        strategy: override.strategy ?? 'first',
        column: override.column ?? undefined,
        divisor: override.divisor,
        disabled: override.disabled,
      });
    }

    return merged;
  }

  private parseOverrides(): Record<string, KpiOverride> {
    const raw = this.configService.get<string>('insights.metricOverrides');
    if (!raw?.trim()) {
      return {};
    }
    try {
      const parsed = JSON.parse(raw) as Record<string, KpiOverride>;
      if (typeof parsed !== 'object' || parsed === null) {
        throw new Error('expected a JSON object');
      }
      return parsed;
    } catch (error) {
      // A broken override must not take the app down — the compiled catalog
      // is a working fallback.
      this.logger.error(
        `Ignoring FB_INSIGHTS_METRIC_OVERRIDES: ${(error as Error).message}`,
      );
      return {};
    }
  }
}
