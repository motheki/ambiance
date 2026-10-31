import { NflError } from "../nflread";

/** Keep source-native IDs so historical records do not depend on ESPN coverage. */
export function isFootballId(id: string): boolean {
  return /^(?:\d{1,12}|\d{2}-\d{7}|espn-\d{1,12}|\d{4}_\d{2}_[A-Z]{2,3}_[A-Z]{2,3})$/.test(
    id,
  );
}

export function footballId(id: string): string {
  if (!isFootballId(id)) throw new NflError("INVALID_ID", 400);
  return id;
}
