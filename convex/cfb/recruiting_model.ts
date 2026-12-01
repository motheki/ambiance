/** College recruiting classes from On3: team class rankings and the top
 * prospects of one class year. Pure and runtime-neutral. */
import { v, type Infer } from "convex/values";

const num = v.union(v.number(), v.null());
const text = v.union(v.string(), v.null());

export const recruitTeam = v.object({
  rank: num,
  name: v.string(),
  /** This site's college team id, when the school is matched. */
  teamId: text,
  commits: num,
  fiveStars: num,
  fourStars: num,
  threeStars: num,
  averageRating: num,
  score: num,
});
export type RecruitTeam = Infer<typeof recruitTeam>;

export const prospectStatus = v.union(
  v.literal("enrolled"),
  v.literal("signed"),
  v.literal("committed"),
  v.literal("uncommitted"),
);
export const prospect = v.object({
  /** On3 Consensus national rank. */
  rank: num,
  name: v.string(),
  position: text,
  hometown: text,
  highSchool: text,
  height: text,
  weight: num,
  stars: num,
  rating: num,
  status: prospectStatus,
  commit: v.union(v.object({ name: v.string(), teamId: text }), v.null()),
});
export type Prospect = Infer<typeof prospect>;

export const recruitingClassFields = {
  year: v.number(),
  retrievedAt: v.number(),
  teams: v.array(recruitTeam),
  prospects: v.array(prospect),
};
export const recruitingClass = v.object(recruitingClassFields);
export type RecruitingClass = Infer<typeof recruitingClass>;

/** Prospects kept per class: the top of the national ranking. */
export const PROSPECT_PAGES = 3;
export const EARLIEST_CLASS = 2020;

/** The class being recruited: it signs in December and February, so after
 * National Signing Day (early February) the next class takes over. */
export function currentClassYear(now = new Date()) {
  return now.getUTCFullYear() + (now.getUTCMonth() >= 2 ? 1 : 0);
}
export function isClassYear(year: number, now = new Date()) {
  return Number.isInteger(year) && year >= EARLIEST_CLASS && year <= currentClassYear(now) + 1;
}

type Json = Record<string, unknown>;
const object = (value: unknown): Json | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : null;
const array = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const string = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;
const finite = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const rounded = (value: unknown, digits = 2) => {
  const n = finite(value);
  return n === null ? null : Math.round(n * 10 ** digits) / 10 ** digits;
};
const count = (value: unknown) => {
  const n = finite(value);
  return n === null || n < 0 ? null : Math.round(n);
};

/** School names compare without case, accents, punctuation or "University". */
export function schoolKey(name: string) {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\buniversity( of)?\b/g, " ")
    .replace(/\bst\.?(?=\s|$)/g, "state")
    .replace(/[^a-z0-9]+/g, "");
}
/** On3 names that differ from ours beyond punctuation, keyed by schoolKey. */
const ALIASES: Record<string, string> = {
  pitt: "pittsburgh",
  olemiss: "olemiss",
  miamifl: "miami",
  miamiflorida: "miami",
  southernmississippi: "southernmiss",
  massachusetts: "umass",
  connecticut: "uconn",
  centralflorida: "ucf",
  southerncalifornia: "usc",
  louisianastatelsu: "lsu",
  ncstate: "ncstate",
  northcarolinastate: "ncstate",
  hawaii: "hawaii",
  sanjosestate: "sanjosestate",
  appstate: "appalachianstate",
  louisianalafayette: "louisiana",
  ulmonroe: "ulmonroe",
  louisianamonroe: "ulmonroe",
  texasamcorpuschristi: "texasamcc",
  floridainternational: "fiu",
  floridaatlantic: "floridaatlantic",
  texassanantonio: "utsa",
  texaselpaso: "utep",
  alabamabirmingham: "uab",
  nevadalasvegas: "unlv",
};

export type TeamRef = {
  teamId: string;
  name: string;
  abbreviation: string | null;
};

/** Resolves On3 organizations to this site's teams by school name, then by
 * abbreviation when the name alone is ambiguous or unmatched. */
export function teamMatcher(teams: TeamRef[]) {
  const byName = new Map<string, string | null>();
  const byAbbreviation = new Map<string, string | null>();
  const add = (map: Map<string, string | null>, key: string, id: string) =>
    map.set(key, map.has(key) && map.get(key) !== id ? null : id);
  for (const team of teams) {
    add(byName, schoolKey(team.name), team.teamId);
    if (team.abbreviation) add(byAbbreviation, team.abbreviation.toUpperCase(), team.teamId);
  }
  return (org: unknown): { name: string; teamId: string | null } | null => {
    const record = object(org);
    const fullName = string(record?.fullName);
    const mascot = string(record?.mascot);
    // A college team's `name` sometimes repeats the mascot; the school is the
    // full name without it.
    const school =
      fullName && mascot && fullName.endsWith(` ${mascot}`)
        ? fullName.slice(0, -mascot.length - 1)
        : (string(record?.name) ?? fullName);
    if (!school) return null;
    const key = schoolKey(school);
    let teamId = byName.get(ALIASES[key] ?? key) ?? null;
    if (!teamId) {
      const abbreviation = string(record?.abbreviation)?.toUpperCase();
      teamId = (abbreviation && byAbbreviation.get(abbreviation)) || null;
    }
    return { name: school, teamId };
  };
}

type Commit = { name: string; teamId: string | null };
const compact = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");

/** Resolves an On3 organization slug ("ohio-state-buckeyes": school, then
 * mascot) to the team whose name is its longest prefix. */
export function slugMatcher(teams: TeamRef[]) {
  const keyed = teams
    .map((team) => ({ key: compact(team.name), team }))
    .filter(({ key }) => key)
    .sort((a, b) => b.key.length - a.key.length);
  return (slug: unknown): Commit | null => {
    const value = string(slug);
    if (!value) return null;
    const key = compact(value);
    const hit = keyed.find((entry) => key.startsWith(entry.key) && key.length > entry.key.length);
    return hit ? { name: hit.team.name, teamId: hit.team.teamId } : null;
  };
}

/** The organizations of a team-rankings page by On3 key. */
export function orgIndex(payload: unknown, match: ReturnType<typeof teamMatcher>) {
  const index = new Map<number, Commit>();
  for (const entry of array(object(payload)?.list)) {
    const org = object(object(entry)?.organization);
    const key = finite(org?.key);
    const resolved = match(org);
    if (key !== null && resolved) index.set(key, resolved);
  }
  return index;
}

/** On3 team class rankings, in rank order. */
export function modelTeams(payload: unknown, match: ReturnType<typeof teamMatcher>) {
  const teams: RecruitTeam[] = [];
  for (const entry of array(object(payload)?.list)) {
    const row = object(entry);
    const org = match(row?.organization);
    if (!row || !org) continue;
    teams.push({
      rank: count(row.overallRank),
      name: org.name,
      teamId: org.teamId,
      commits: count(row.commits),
      fiveStars: count(row.fiveStars),
      fourStars: count(row.fourStars),
      threeStars: count(row.threeStars),
      averageRating: rounded(row.appliedAverageRating),
      score: rounded(row.appliedTotalRating),
    });
  }
  return teams.sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity));
}

function status(value: unknown): Prospect["status"] {
  const s = object(value);
  if (s?.isEnrolled === true) return "enrolled";
  if (s?.isSigned === true) return "signed";
  if (s?.isCommitted === true) return "committed";
  return "uncommitted";
}

/** On3 Consensus prospect rankings (one or more pages), in rank order. A
 * prospect who has committed but not enrolled names the school only by On3
 * key and slug: `orgs` and `slug` resolve those. */
export function modelProspects(
  pages: unknown[],
  match: ReturnType<typeof teamMatcher>,
  orgs: Map<number, Commit> = new Map(),
  slug: (value: unknown) => Commit | null = () => null,
) {
  const seen = new Set<string>();
  const prospects: Prospect[] = [];
  for (const page of pages) {
    for (const entry of array(object(page)?.list)) {
      const row = object(entry);
      const person = object(row?.person);
      const name = string(person?.name);
      const key = String(person?.key ?? name);
      if (!row || !person || !name || seen.has(key)) continue;
      seen.add(key);
      const rating = object(person.rating);
      const state = status(person.status);
      const committed = object(person.status);
      const orgKey = finite(committed?.committedOrganizationKey);
      const commit =
        state === "uncommitted"
          ? null
          : (match(row.collegeTeam) ??
            (orgKey !== null ? orgs.get(orgKey) : undefined) ??
            slug(committed?.committedOrganizationSlug));
      prospects.push({
        rank: count(row.consensusOverallRank) ?? count(rating?.consensusNationalRank),
        name,
        position: string(row.positionAbbreviation) ?? string(person.positionAbbreviation),
        hometown: string(person.homeTownName)?.replace(/^\((.*)\)$/, "$1") ?? null,
        highSchool: string(person.highSchoolName),
        height: string(person.formattedHeight),
        weight: count(person.weight),
        stars: count(rating?.consensusStars) ?? count(rating?.stars),
        rating: rounded(rating?.consensusRating) ?? rounded(rating?.rating),
        status: state,
        commit,
      });
    }
  }
  return prospects.sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity));
}
