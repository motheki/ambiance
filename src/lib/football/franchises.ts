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

/** Clubs before the franchise era, as [team id, roster code, first season, last
 * season, name]. No publisher names them reliably: the release files carry only
 * a code, and ESPN's records for these years mislabel and omit clubs (it has no
 * All-America Football Conference at all). Every code and span was read from
 * the roster files; names follow the league's own record of each season.
 * A club that survives keeps its franchise id, so the 1921 Packers are team 9.
 * A club that does not gets one `historical-` id for its whole life; where a
 * code served several clubs the id carries the two-digit first season. A
 * relocation or a rename is the same club (Pottsville to Boston, Decatur to
 * Chicago); a merger of two clubs for one season is its own. */
const EARLY: readonly (readonly [string, string, number, number, string])[] = [
  ["1", "ATL", 1966, 1969, "Atlanta Falcons"],
  ["2", "BUF", 1960, 1969, "Buffalo Bills"],
  ["3", "DEC", 1920, 1920, "Decatur Staleys"],
  ["3", "CHS", 1921, 1921, "Chicago Staleys"],
  ["3", "CHB", 1922, 1959, "Chicago Bears"],
  ["3", "CHI", 1960, 1969, "Chicago Bears"],
  ["4", "CIN", 1968, 1969, "Cincinnati Bengals"],
  // The Browns and the 49ers joined the league from the AAFC in 1950.
  ["5", "CLE", 1946, 1969, "Cleveland Browns"],
  ["6", "COW", 1960, 1962, "Dallas Cowboys"],
  ["6", "DAL", 1963, 1969, "Dallas Cowboys"],
  ["7", "DEN", 1960, 1969, "Denver Broncos"],
  ["8", "POR", 1930, 1933, "Portsmouth Spartans"],
  ["8", "DET", 1934, 1969, "Detroit Lions"],
  ["9", "GB", 1921, 1969, "Green Bay Packers"],
  ["10", "HOU", 1960, 1969, "Houston Oilers"],
  ["11", "BAL", 1953, 1969, "Baltimore Colts"],
  ["12", "TEX", 1960, 1962, "Dallas Texans"],
  ["12", "KC", 1963, 1969, "Kansas City Chiefs"],
  ["13", "OAK", 1960, 1969, "Oakland Raiders"],
  // The Rams sat out 1943. In 1946 Cleveland's code passes to the Browns.
  ["14", "CLE", 1937, 1942, "Cleveland Rams"],
  ["14", "CLE", 1944, 1945, "Cleveland Rams"],
  ["14", "RAM", 1946, 1949, "Los Angeles Rams"],
  ["14", "LA", 1950, 1959, "Los Angeles Rams"],
  ["14", "RAM", 1960, 1960, "Los Angeles Rams"],
  ["14", "LA", 1961, 1969, "Los Angeles Rams"],
  ["15", "MIA", 1966, 1969, "Miami Dolphins"],
  ["16", "MIN", 1961, 1969, "Minnesota Vikings"],
  ["17", "BOS", 1960, 1969, "Boston Patriots"],
  ["18", "NO", 1967, 1969, "New Orleans Saints"],
  ["19", "NY", 1925, 1926, "New York Giants"],
  ["19", "NYG", 1927, 1928, "New York Giants"],
  ["19", "NY", 1929, 1945, "New York Giants"],
  ["19", "NYG", 1946, 1951, "New York Giants"],
  ["19", "NY", 1952, 1959, "New York Giants"],
  ["19", "NYG", 1960, 1969, "New York Giants"],
  ["20", "NYT", 1960, 1962, "New York Titans"],
  ["20", "NYJ", 1963, 1969, "New York Jets"],
  // 1943 is the merged Phil-Pitt club's season, not the Eagles' or the Steelers'.
  ["21", "PHI", 1933, 1942, "Philadelphia Eagles"],
  ["21", "PHI", 1944, 1969, "Philadelphia Eagles"],
  // 1944 is the merged Card-Pitt club's season.
  ["22", "CHC", 1920, 1943, "Chicago Cardinals"],
  ["22", "CHC", 1945, 1959, "Chicago Cardinals"],
  ["22", "STL", 1960, 1969, "St. Louis Cardinals"],
  ["23", "PIT", 1933, 1939, "Pittsburgh Pirates"],
  ["23", "PIT", 1940, 1942, "Pittsburgh Steelers"],
  ["23", "PIT", 1945, 1969, "Pittsburgh Steelers"],
  ["24", "CHR", 1960, 1960, "Los Angeles Chargers"],
  ["24", "SD", 1961, 1969, "San Diego Chargers"],
  ["25", "SF", 1946, 1969, "San Francisco 49ers"],
  ["28", "BOS", 1932, 1932, "Boston Braves"],
  ["28", "BOS", 1933, 1936, "Boston Redskins"],
  ["28", "WAS", 1937, 1969, "Washington Redskins"],
  ["historical-AKR", "AKR", 1920, 1925, "Akron Pros"],
  ["historical-AKR", "AKR", 1926, 1926, "Akron Indians"],
  ["historical-BAL-47", "BAL", 1947, 1950, "Baltimore Colts"],
  ["historical-BOS-44", "BOS", 1944, 1948, "Boston Yanks"],
  ["historical-BRK-26", "BRK", 1926, 1926, "Brooklyn Lions"],
  ["historical-BRK-30", "BRK", 1930, 1943, "Brooklyn Dodgers"],
  ["historical-BRK-30", "BRK", 1944, 1944, "Brooklyn Tigers"],
  ["historical-BRK-46", "BRK", 1946, 1948, "Brooklyn Dodgers"],
  ["historical-BUF-20", "BUF", 1920, 1923, "Buffalo All-Americans"],
  ["historical-BUF-20", "BUF", 1924, 1925, "Buffalo Bisons"],
  ["historical-BUF-20", "BUF", 1926, 1926, "Buffalo Rangers"],
  // No Buffalo club played in 1928.
  ["historical-BUF-20", "BUF", 1927, 1927, "Buffalo Bisons"],
  ["historical-BUF-20", "BUF", 1929, 1929, "Buffalo Bisons"],
  ["historical-BUF-46", "BUF", 1946, 1946, "Buffalo Bisons"],
  ["historical-BUF-46", "BUF", 1947, 1949, "Buffalo Bills"],
  ["historical-C-P", "C-P", 1944, 1944, "Card-Pitt"],
  ["historical-CAN", "CAN", 1920, 1923, "Canton Bulldogs"],
  ["historical-CAN", "CAN", 1925, 1926, "Canton Bulldogs"],
  ["historical-CHR", "CHR", 1946, 1948, "Chicago Rockets"],
  ["historical-CHR", "CHH", 1949, 1949, "Chicago Hornets"],
  ["historical-CHT", "CHT", 1920, 1920, "Chicago Tigers"],
  ["historical-CIN-21", "CIN", 1921, 1921, "Cincinnati Celts"],
  ["historical-CIN-33", "CIN", 1933, 1934, "Cincinnati Reds"],
  ["historical-CLE-20", "CLE", 1920, 1920, "Cleveland Tigers"],
  ["historical-CLE-20", "CLE", 1921, 1921, "Cleveland Indians"],
  ["historical-CLE-23", "CLE", 1923, 1923, "Cleveland Indians"],
  ["historical-CLE-23", "CLE", 1924, 1925, "Cleveland Bulldogs"],
  ["historical-CLE-23", "CLE", 1927, 1927, "Cleveland Bulldogs"],
  ["historical-CLE-31", "CLE", 1931, 1931, "Cleveland Indians"],
  ["historical-COL", "COL", 1920, 1922, "Columbus Panhandles"],
  ["historical-COL", "COL", 1923, 1926, "Columbus Tigers"],
  ["historical-DAL-52", "DAL", 1952, 1952, "Dallas Texans"],
  ["historical-DAY", "DAY", 1920, 1929, "Dayton Triangles"],
  ["historical-DET-20", "DET", 1920, 1920, "Detroit Heralds"],
  ["historical-DET-20", "DET", 1921, 1921, "Detroit Tigers"],
  ["historical-DET-25", "DET", 1925, 1926, "Detroit Panthers"],
  ["historical-DET-28", "DET", 1928, 1928, "Detroit Wolverines"],
  ["historical-DON", "DON", 1946, 1949, "Los Angeles Dons"],
  ["historical-DUL", "DUL", 1923, 1925, "Duluth Kelleys"],
  ["historical-DUL", "DUL", 1926, 1927, "Duluth Eskimos"],
  ["historical-ECG", "ECG", 1921, 1922, "Evansville Crimson Giants"],
  ["historical-FYJ", "FYJ", 1924, 1931, "Frankford Yellow Jackets"],
  ["historical-HAM", "HAM", 1920, 1926, "Hammond Pros"],
  ["historical-HAR", "HAR", 1926, 1926, "Hartford Blues"],
  ["historical-KC-24", "KC", 1924, 1924, "Kansas City Blues"],
  ["historical-KC-24", "KC", 1925, 1926, "Kansas City Cowboys"],
  ["historical-KEN", "KEN", 1924, 1924, "Kenosha Maroons"],
  ["historical-LA-26", "LA", 1926, 1926, "Los Angeles Buccaneers"],
  ["historical-LOU", "LOU", 1921, 1923, "Louisville Brecks"],
  ["historical-LOU", "LOU", 1926, 1926, "Louisville Colonels"],
  ["historical-MIA-46", "MIA", 1946, 1946, "Miami Seahawks"],
  ["historical-MIL", "MIL", 1922, 1926, "Milwaukee Badgers"],
  ["historical-MIN-21", "MIN", 1921, 1924, "Minneapolis Marines"],
  ["historical-MIN-21", "MIN", 1929, 1930, "Minneapolis Red Jackets"],
  ["historical-MUN", "MUN", 1920, 1921, "Muncie Flyers"],
  ["historical-NY-21", "NY", 1921, 1921, "New York Brickley Giants"],
  ["historical-NYB", "NYB", 1949, 1949, "New York Bulldogs"],
  ["historical-NYY-27", "NYY", 1927, 1928, "New York Yankees"],
  ["historical-NYY-46", "NYY", 1946, 1949, "New York Yankees"],
  ["historical-NYY-50", "NYY", 1950, 1951, "New York Yanks"],
  ["historical-OOR", "OOR", 1922, 1923, "Oorang Indians"],
  ["historical-ORG", "ORG", 1929, 1929, "Orange Tornadoes"],
  ["historical-ORG", "NEW", 1930, 1930, "Newark Tornadoes"],
  ["historical-P-P", "P-P", 1943, 1943, "Phil-Pitt Steagles"],
  ["historical-POT", "POT", 1925, 1928, "Pottsville Maroons"],
  ["historical-POT", "BOS", 1929, 1929, "Boston Bulldogs"],
  ["historical-PRO", "PRO", 1925, 1931, "Providence Steam Roller"],
  ["historical-RAC", "RAC", 1922, 1924, "Racine Legion"],
  ["historical-RAC", "RAC", 1926, 1926, "Racine Tornadoes"],
  ["historical-RI", "RI", 1920, 1925, "Rock Island Independents"],
  ["historical-ROC", "ROC", 1920, 1925, "Rochester Jeffersons"],
  ["historical-SI", "SI", 1929, 1932, "Staten Island Stapletons"],
  ["historical-STL-23", "STL", 1923, 1923, "St. Louis All-Stars"],
  ["historical-STL-34", "STL", 1934, 1934, "St. Louis Gunners"],
  ["historical-TOL", "TOL", 1922, 1923, "Toledo Maroons"],
  ["historical-TON", "TON", 1921, 1921, "Tonawanda Kardex"],
  ["historical-WAS-21", "WAS", 1921, 1921, "Washington Senators"],
];

/** Every code a publisher uses for a franchise from 1999 on, by franchise id.
 * The first is the release files' own. ARZ, BLT, CLV, HST and SL are the
 * league's club codes, which the 2002–2015 roster files carry; left unmapped
 * they put five rosters under teams of their own beside the real franchise. */
const MODERN: Record<string, readonly string[]> = {
  "1": ["ATL"],
  "2": ["BUF"],
  "3": ["CHI"],
  "4": ["CIN"],
  "5": ["CLE", "CLV"],
  "6": ["DAL"],
  "7": ["DEN"],
  "8": ["DET"],
  "9": ["GB"],
  "10": ["TEN"],
  "11": ["IND"],
  "12": ["KC"],
  "13": ["LV", "OAK"],
  "14": ["LA", "LAR", "STL", "SL"],
  "15": ["MIA"],
  "16": ["MIN"],
  "17": ["NE"],
  "18": ["NO"],
  "19": ["NYG"],
  "20": ["NYJ"],
  "21": ["PHI"],
  "22": ["ARI", "ARZ"],
  "23": ["PIT"],
  "24": ["LAC", "SD"],
  "25": ["SF"],
  "26": ["SEA"],
  "27": ["TB"],
  "28": ["WAS", "WSH"],
  "29": ["CAR"],
  "30": ["JAX", "JAC"],
  "33": ["BAL", "BLT"],
  "34": ["HOU", "HST"],
};
const MODERN_ID = new Map(
  Object.entries(MODERN).flatMap(([id, codes]) => codes.map((code) => [code, id] as const)),
);
/** What a club was called in a season from 1999 on, where that differs from
 * today's name in the teams file: [team id, first season, last season, name]. */
const FORMER_NAMES: readonly (readonly [string, number, number, string])[] = [
  ["13", 1999, 2019, "Oakland Raiders"],
  ["14", 1999, 2015, "St. Louis Rams"],
  ["24", 1999, 2016, "San Diego Chargers"],
  ["28", 1999, 2019, "Washington Redskins"],
  ["28", 2020, 2021, "Washington Football Team"],
];
/** Franchises whose present-day mark belongs to a different identity than the
 * one they carried through the franchise era (Oilers → Titans, Redskins →
 * Commanders). Publishers serve only today's logo, so those seasons show the
 * name without a mark. */
const REBRANDED = new Set(["10", "28"]);
/** Whether today's logo of a franchise may stand for it in a season. */
export function currentMarkApplies(id: string, season: number): boolean {
  return season > FRANCHISE_ERA.to || !REBRANDED.has(id);
}

/** The one place a publisher's team code becomes a team: release-file codes,
 * the league's club codes and ESPN's abbreviations all resolve here, by season.
 * Null means no club is known by that code that season; callers keep such a
 * code as an observation of that season alone rather than guess. */
export function teamIdFor(code: string, season: number): string | null {
  const upper = code.toUpperCase();
  if (season > FRANCHISE_ERA.to) return MODERN_ID.get(upper) ?? null;
  if (inFranchiseEra(season)) return franchiseId(upper, season);
  return (
    EARLY.find(([, c, from, to]) => c === upper && season >= from && season <= to)?.[0] ?? null
  );
}
/** A team id for a code with no season to read it in (a link, a question):
 * today's franchises only. */
export function currentTeamId(code: string): string | null {
  return MODERN_ID.get(code.toUpperCase()) ?? null;
}
/** The club's name that season where this registry is the authority: always
 * before the franchise era, and for a since-renamed club after it. Null leaves
 * the name to the season's own source record. */
export function teamNameIn(id: string, season: number): string | null {
  if (season > FRANCHISE_ERA.to)
    return (
      FORMER_NAMES.find(([f, from, to]) => f === id && season >= from && season <= to)?.[3] ?? null
    );
  if (inFranchiseEra(season)) return null;
  return EARLY.find(([f, , from, to]) => f === id && season >= from && season <= to)?.[4] ?? null;
}
/** The abbreviation a team is shown and asked about by: a franchise's present
 * one, whatever the season; a defunct club's own code. */
export function teamAbbreviationFor(code: string, season: number): string {
  const upper = code.toUpperCase();
  const id = teamIdFor(upper, season);
  return (id && CANONICAL[id]) ?? upper;
}
/** Every club of a season before the franchise era, as [id, code, name]. */
export function earlyClubsIn(season: number): [string, string, string][] {
  return EARLY.filter(([, , from, to]) => season >= from && season <= to).map(
    ([id, code, , , name]) => [id, code, name],
  );
}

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
