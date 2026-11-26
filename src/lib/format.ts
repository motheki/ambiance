/**
 * The one number formatter. The same kind of statistic renders with the same
 * precision on every page:
 * - counts and totals: integers with grouping (3,668); fractional counts such
 *   as half sacks keep one decimal
 * - averages, per-game and per-attempt rates, ratings: one decimal (8.0)
 * - percentages: one decimal with % (69.3%)
 * - percentiles: integers
 * - missing: an em dash, never 0
 */
export const MISSING = "—";

export type StatKind = "count" | "average" | "percent" | "rating" | "percentile" | "year";

const integer = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
// Never print "-0" or "-0.0".
const clean = (value: number, digits: number) =>
  Math.abs(value) < 0.5 * 10 ** -digits ? 0 : value;

export function formatCount(value: number | null | undefined): string {
  if (!finite(value)) return MISSING;
  const tenths = Math.round(value * 10) / 10;
  return Number.isInteger(tenths)
    ? integer.format(clean(tenths, 0))
    : oneDecimal.format(clean(tenths, 1));
}
export function formatAverage(value: number | null | undefined): string {
  return finite(value) ? oneDecimal.format(clean(value, 1)) : MISSING;
}
export function formatPercent(value: number | null | undefined): string {
  return finite(value) ? `${oneDecimal.format(clean(value, 1))}%` : MISSING;
}
export function formatPercentile(value: number | null | undefined): string {
  return finite(value) ? integer.format(clean(Math.round(value), 0)) : MISSING;
}
/** "st", "nd", "rd" or "th" for a whole number: 1st, 22nd, 13th. */
export function ordinalSuffix(value: number): string {
  const whole = Math.abs(Math.trunc(value));
  const tens = whole % 100;
  if (tens >= 11 && tens <= 13) return "th";
  return ["th", "st", "nd", "rd"][whole % 10] ?? "th";
}
export function formatYear(value: number | null | undefined): string {
  return finite(value) ? String(Math.trunc(value)) : MISSING;
}
/** Integers stay integers; anything fractional gets one decimal. */
export function formatNumber(value: number | null | undefined): string {
  return formatCount(value);
}

export function formatStat(value: number | null | undefined, kind: StatKind = "count"): string {
  switch (kind) {
    case "average":
    case "rating":
      return formatAverage(value);
    case "percent":
      return formatPercent(value);
    case "percentile":
      return formatPercentile(value);
    case "year":
      return formatYear(value);
    default:
      return formatCount(value);
  }
}

/** "12-2", or "9-3-1" with ties. Unknown or empty records are a dash. */
export function formatRecord(
  wins: number | null | undefined,
  losses: number | null | undefined,
  ties?: number | null,
): string {
  if (!finite(wins) || !finite(losses)) return MISSING;
  if (wins + losses + (ties ?? 0) === 0) return MISSING;
  return `${wins}-${losses}${ties ? `-${ties}` : ""}`;
}

const PERCENTILE = /percentile/i;
const PERCENT = /(?:percent|percentage|pct|_rate\b|\brate$)|%/i;
const RATING = /(?:rating|_rat$|qbr)/i;
const AVERAGE =
  /(?:per[\s_-]|_per_|\bper\b|avg|average|_att$|\/|adot|separation|cushion|time[\s_]to[\s_]throw|over[\s_]expected|above[\s_]expectation|_ypc|yards per)/i;
const YEAR = /(?:draftYear|^season$|year$)/i;

/** Infers how a provider metric should be formatted from its key and label. */
export function statKind(key: string, label = "", display?: string | null): StatKind {
  const text = `${key} ${label}`;
  if (YEAR.test(key)) return "year";
  if (PERCENTILE.test(text)) return "percentile";
  if (display?.trim().endsWith("%") || PERCENT.test(text)) return "percent";
  if (RATING.test(text)) return "rating";
  if (AVERAGE.test(text)) return "average";
  return "count";
}

/** Some sources publish shares as fractions (0.215) under a percent key. */
function percentPoints(key: string, value: number) {
  return /_pct$/i.test(key) && Math.abs(value) <= 1.5 ? value * 100 : value;
}

export type MetricLike = {
  key: string;
  label?: string;
  value: number | null;
  displayValue?: string | null;
};

/** Formats a provider metric, falling back to its display text when no value is numeric. */
export function formatMetric(metric: MetricLike): string {
  const kind = statKind(metric.key, metric.label, metric.displayValue);
  if (finite(metric.value))
    return formatStat(
      kind === "percent" ? percentPoints(metric.key, metric.value) : metric.value,
      kind,
    );
  const display = metric.displayValue?.trim();
  if (!display) return MISSING;
  const numeric = /^(-?[\d,]+(?:\.\d+)?)\s*(%)?$/.exec(display);
  if (numeric) {
    const value = Number(numeric[1].replaceAll(",", ""));
    return formatStat(value, numeric[2] ? "percent" : kind);
  }
  if (/^(?:NaN|[-+]?Infinity)$/i.test(display)) return MISSING;
  return display.replace(/-?\d+\.\d+/g, (token) => formatAverage(Number(token)));
}

/** Precision for college statistics, named by their published format. */
export type CfbFormatName = "int" | "dec1" | "dec2" | "pct1";
export function cfbStatKind(format: CfbFormatName = "int"): StatKind {
  return format === "pct1" ? "percent" : format === "int" ? "count" : "average";
}
export function formatCfbStat(value: number | null | undefined, format: CfbFormatName = "int") {
  return formatStat(value, cfbStatKind(format));
}
