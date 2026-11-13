/** source values are observations: blank, invalid and non-finite numbers are not zero. */
export function text(value: string | undefined): string | null {
  const result = value?.trim();
  return !result || /^(?:NA|N\/A|NULL|NaN|\\N)$/i.test(result) ? null : result;
}
export function number(value: string | undefined): number | null {
  const cleaned = text(value);
  if (!cleaned || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(cleaned)) return null;
  const result = Number(cleaned);
  return Number.isFinite(result) ? result : null;
}
export function integer(value: string | undefined, label: string): number {
  const result = number(value);
  if (result === null || !Number.isSafeInteger(result)) throw new Error(`Invalid ${label}`);
  return result;
}
export function seasonType(value: string | undefined): "PRE" | "REG" | "POST" {
  const cleaned = text(value)?.toUpperCase();
  if (cleaned === "PRE" || cleaned === "REG") return cleaned;
  if (["POST", "WC", "DIV", "CON", "SB"].includes(cleaned ?? "")) return "POST";
  throw new Error(`Unsupported season type: ${value ?? "missing"}`);
}
export const typeNumber = (type: string) => (type === "REG" ? 2 : type === "POST" ? 3 : 1);
export function height(value: string | undefined): string | null {
  const inches = number(value);
  return inches !== null && inches >= 48 && inches <= 96
    ? `${Math.floor(inches / 12)}' ${Number((inches % 12).toFixed(2))}"`
    : null;
}
export function espnId(value: string | undefined): string | null {
  const id = text(value);
  return id && /^\d{1,12}$/.test(id) && Number(id) > 0 ? String(Number(id)) : null;
}
export function gsisId(value: string | undefined): string | null {
  const id = text(value);
  return id && /^(?:00|0s)-\d{7}$/.test(id) ? id : null;
}
export function gsisItId(value: string | undefined): string | null {
  const id = espnId(value);
  return id ? `gsis-it-${id}` : null;
}
export function esbId(value: string | undefined): string | null {
  const id = text(value);
  return id && /^[A-Z]{3}\d{6}$/.test(id) ? `esb-${id}` : null;
}
export function pfrId(value: string | undefined): string | null {
  const id = text(value);
  return id && /^[A-Za-z0-9]{1,20}$/.test(id) ? `pfr-${id}` : null;
}

const eastern = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
/** NFLverse schedule times are Eastern wall times, including daylight saving time. */
export function gameDate(day: string | undefined, time: string | undefined): string {
  const date = text(day);
  if (
    !date ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date
  )
    throw new Error("Invalid schedule gameday");
  const clock = text(time);
  if (!clock) return date;
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(clock))
    throw new Error("Invalid schedule gametime");
  const wall = Date.parse(`${date}T${clock.length === 5 ? `${clock}:00` : clock}Z`);
  let utc = wall;
  for (let i = 0; i < 3; i++) {
    const parts = Object.fromEntries(eastern.formatToParts(utc).map((p) => [p.type, p.value]));
    const represented = Date.UTC(
      +parts.year,
      +parts.month - 1,
      +parts.day,
      +parts.hour,
      +parts.minute,
      +parts.second,
    );
    const delta = wall - represented;
    if (!delta) return new Date(utc).toISOString().replace(".000Z", "Z");
    utc += delta;
  }
  throw new Error("Invalid Eastern schedule time");
}
