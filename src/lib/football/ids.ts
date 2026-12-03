import { NflError } from "../nflread";
import { currentTeamId } from "./franchises";

/** Keep source-native IDs so historical records do not depend on ESPN coverage. */
export function isFootballId(id: string): boolean {
  return /^(?:\d{1,12}|(?:\d{2}|0s)-\d{7}|espn-\d{1,12}|pfr-[A-Za-z0-9]{1,20}|gsis-it-[1-9]\d{0,11}|esb-[A-Z]{3}\d{6}|roster-[a-f0-9]{20}|historical-[A-Z0-9-]{1,8}|\d{4}_\d{2}_[A-Z]{2,3}_[A-Z]{2,3})$/.test(
    id,
  );
}

/** A team id from a link or a question: an id as it is, or a present-day code
 * resolved through the shared registry (see ./franchises). Codes that name a
 * club only in one season are read by `teamIdFor`, which takes the season. */
export function footballTeamId(id: string): string {
  // Links minted while the league's club codes were still teams of their own.
  const retired = /^historical-(ARZ|BLT|CLV|HST|SL)$/i.exec(id);
  const alias = currentTeamId(retired ? retired[1] : id);
  if (alias) return alias;
  if (!/^(?:\d{1,12}|historical-[A-Z0-9-]{1,8})$/.test(id)) throw new NflError("INVALID_ID", 400);
  return id;
}

export function footballId(id: string): string {
  if (!isFootballId(id)) throw new NflError("INVALID_ID", 400);
  return id;
}
