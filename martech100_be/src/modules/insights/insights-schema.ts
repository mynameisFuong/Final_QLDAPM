import { Prisma } from '@prisma/client';

/**
 * Column metadata read from Prisma's DMMF at startup instead of being listed
 * by hand, so the KPI catalog (and anything injected through
 * FB_INSIGHTS_METRIC_OVERRIDES) can be validated against the real table:
 * a KPI whose `column` does not exist is routed into `extras` rather than
 * blowing up the write, and Int columns get rounded while Float columns keep
 * their decimals.
 */
export type ColumnKind =
  'Int' | 'Float' | 'Json' | 'Boolean' | 'String' | 'DateTime' | 'Other';

function readColumns(model: string): Map<string, ColumnKind> {
  const definition = Prisma.dmmf.datamodel.models.find(
    (candidate) => candidate.name === model,
  );
  if (!definition) {
    throw new Error(`Unknown Prisma model "${model}"`);
  }

  const columns = new Map<string, ColumnKind>();
  for (const field of definition.fields) {
    if (field.kind === 'object') {
      continue;
    }
    const known: readonly string[] = [
      'Int',
      'Float',
      'Json',
      'Boolean',
      'String',
      'DateTime',
    ];
    const kind: ColumnKind = known.includes(field.type)
      ? (field.type as ColumnKind)
      : 'Other';
    columns.set(field.name, kind);
  }
  return columns;
}

export const DAILY_COLUMNS = readColumns('PageInsightDaily');
export const POST_COLUMNS = readColumns('PagePostInsight');
export const VIDEO_COLUMNS = readColumns('PageVideoInsight');

/** Coerces a resolved KPI value to what the column can actually store. */
export function coerceForColumn(kind: ColumnKind, value: unknown): unknown {
  switch (kind) {
    case 'Int': {
      const numeric = Number(value);
      return Number.isFinite(numeric) ? Math.round(numeric) : 0;
    }
    case 'Float': {
      const numeric = Number(value);
      return Number.isFinite(numeric) ? numeric : 0;
    }
    case 'Json':
      return value ?? null;
    case 'Boolean':
      return Boolean(value);
    default:
      return value;
  }
}
