/** Franchise crosswalk for the seasons ESPN publishes complete schedules that
 * NFLverse does not (1970–1998, from the AFL–NFL merger to the first NFLverse
 * schedule). It maps the team code used in that season's NFLverse roster file
 * to the franchise's stable ESPN team id, which is the application's team id.
 * Every span was read from the roster files themselves; ingestion re-checks each
 * season against ESPN's own team list and fails closed on any disagreement. */
export const FRANCHISE_ERA = { from: 1970, to: 1998 } as const;
export function inFranchiseEra(season: number): boolean {
  return season >= FRANCHISE_ERA.from && season <= FRANCHISE_ERA.to;
}

/** [ESPN team id, roster code, first season, last season] */
const SPANS: readonly (readonly [string, string, number, number])[] = [
  ["1", "ATL", 1970, 1998],
  ["2", "BUF", 1970, 1998],
  ["3", "CHI", 1970, 1998],
  ["4", "CIN", 1970, 1998],
  // The Browns did not field a team from 1996 through 1998.
  ["5", "CLE", 1970, 1995],
  ["6", "DAL", 1970, 1998],
  ["7", "DEN", 1970, 1998],
  ["8", "DET", 1970, 1998],
  ["9", "GB", 1970, 1998],
  // Houston Oilers, then Tennessee Oilers.
  ["10", "HOU", 1970, 1996],
  ["10", "TEN", 1997, 1998],
  // Baltimore Colts, then Indianapolis Colts.
  ["11", "BAL", 1970, 1983],
  ["11", "IND", 1984, 1998],
  ["12", "KC", 1970, 1998],
  // Oakland, Los Angeles, then Oakland Raiders.
  ["13", "OAK", 1970, 1981],
  ["13", "RAI", 1982, 1994],
  ["13", "OAK", 1995, 1998],
  // Los Angeles Rams, then St. Louis Rams.
  ["14", "LA", 1970, 1981],
  ["14", "RAM", 1982, 1994],
  ["14", "STL", 1995, 1998],
  ["15", "MIA", 1970, 1998],
  ["16", "MIN", 1970, 1998],
  // Boston Patriots for one merged season, then New England.
  ["17", "BOS", 1970, 1970],
  ["17", "NE", 1971, 1998],
  ["18", "NO", 1970, 1998],
  ["19", "NYG", 1970, 1998],
  ["20", "NYJ", 1970, 1998],
  ["21", "PHI", 1970, 1998],
  // St. Louis, Phoenix, then Arizona Cardinals.
  ["22", "STL", 1970, 1987],
  ["22", "PHO", 1988, 1993],
  ["22", "ARI", 1994, 1998],
  ["23", "PIT", 1970, 1998],
  ["24", "SD", 1970, 1998],
  ["25", "SF", 1970, 1998],
  ["26", "SEA", 1976, 1998],
  ["27", "TB", 1976, 1998],
  ["28", "WAS", 1970, 1998],
  ["29", "CAR", 1995, 1998],
  ["30", "JAX", 1995, 1998],
  ["33", "BAL", 1996, 1998],
];

/** The question parser's franchise vocabulary, keyed by ESPN team id. */
const CANONICAL: Record<string, string> = {
  "1": "ATL",
  "2": "BUF",
  "3": "CHI",
  "4": "CIN",
  "5": "CLE",
  "6": "DAL",
  "7": "DEN",
  "8": "DET",
  "9": "GB",
  "10": "TEN",
  "11": "IND",
  "12": "KC",
  "13": "LV",
  "14": "LA",
  "15": "MIA",
  "16": "MIN",
  "17": "NE",
  "18": "NO",
  "19": "NYG",
  "20": "NYJ",
  "21": "PHI",
  "22": "ARI",
  "23": "PIT",
  "24": "LAC",
  "25": "SF",
  "26": "SEA",
  "27": "TB",
  "28": "WAS",
  "29": "CAR",
  "30": "JAX",
  "33": "BAL",
  "34": "HOU",
};

/** Franchise id for a team code in a franchise-era season; null outside it.
 * The season's own roster code wins (HOU is the 1985 Oilers, not the Texans).
 * A present-day code is accepted only for a franchise that played that season:
 * the players directory labels a 1994 Ram with today's "LA". */
export function franchiseId(code: string, season: number): string | null {
  if (!inFranchiseEra(season)) return null;
  const upper = code.toUpperCase();
  const span = SPANS.find(([, c, from, to]) => c === upper && season >= from && season <= to);
  if (span) return span[0];
  const modern = Object.entries(CANONICAL).find(([, abbreviation]) => abbreviation === upper)?.[0];
  return modern && SPANS.some(([id, , from, to]) => id === modern && season >= from && season <= to)
    ? modern
    : null;
}
/** That season's roster code for a franchise; null when it fielded no team. */
export function franchiseCode(id: string, season: number): string | null {
  if (!inFranchiseEra(season)) return null;
  return SPANS.find(([f, , from, to]) => f === id && season >= from && season <= to)?.[1] ?? null;
}
export function franchiseAbbreviation(id: string): string | null {
  return CANONICAL[id] ?? null;
}
/** Every franchise active in a franchise-era season, as [id, roster code]. */
export function franchisesIn(season: number): [string, string][] {
  if (!inFranchiseEra(season)) return [];
  return SPANS.filter(([, , from, to]) => season >= from && season <= to).map(([id, code]) => [
    id,
    code,
  ]);
}
