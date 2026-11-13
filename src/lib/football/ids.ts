import { NflError } from "../nflread";

/** Keep source-native IDs so historical records do not depend on ESPN coverage. */
export function isFootballId(id: string): boolean {
  return /^(?:\d{1,12}|(?:\d{2}|0s)-\d{7}|espn-\d{1,12}|pfr-[A-Za-z0-9]{1,20}|gsis-it-[1-9]\d{0,11}|esb-[A-Z]{3}\d{6}|roster-[a-f0-9]{20}|historical-[A-Z0-9-]{1,8}|\d{4}_\d{2}_[A-Z]{2,3}_[A-Z]{2,3})$/.test(
    id,
  );
}

const TEAM_ALIASES: Record<string, string> = {
  ARI: "22",
  ATL: "1",
  BAL: "33",
  BUF: "2",
  CAR: "29",
  CHI: "3",
  CIN: "4",
  CLE: "5",
  DAL: "6",
  DEN: "7",
  DET: "8",
  GB: "9",
  HOU: "34",
  IND: "11",
  JAX: "30",
  JAC: "30",
  KC: "12",
  LV: "13",
  OAK: "13",
  LAC: "24",
  SD: "24",
  LAR: "14",
  LA: "14",
  STL: "14",
  MIA: "15",
  MIN: "16",
  NE: "17",
  NO: "18",
  NYG: "19",
  NYJ: "20",
  PHI: "21",
  PIT: "23",
  SF: "25",
  SEA: "26",
  TB: "27",
  TEN: "10",
  WSH: "28",
  WAS: "28",
};

/** Abbreviation aliases refer to current franchises; historical IDs remain explicit. */
export function footballTeamId(id: string): string {
  const alias = TEAM_ALIASES[id.toUpperCase()];
  if (alias) return alias;
  if (!/^(?:\d{1,12}|historical-[A-Z0-9-]{1,8})$/.test(id)) throw new NflError("INVALID_ID", 400);
  return id;
}

export function footballId(id: string): string {
  if (!isFootballId(id)) throw new NflError("INVALID_ID", 400);
  return id;
}
