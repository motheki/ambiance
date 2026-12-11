/**
 * sdvplot keeps three files for a league: its teams, every name and id a team
 * goes by in a dozen sources, and a record of every logo. The site asks it for
 * chart colors alone, by ESPN id, and a Worker that has just started read all
 * three before it could color its first chart: 2.6 MB for college football,
 * most of the cost of that first page. The build keeps what the colors need.
 */

/** The id systems `src/lib/football/team-colors.ts` resolves a team through. */
export const KEPT_ID_SYSTEMS = new Set(["espn", "team_id"]);

/** How sdvplot marks what a league file holds: `// src/data/aliases/cfb.ts`. */
const HOLDS = /^\/\/ src\/data\/([a-z]+)\/[a-z0-9_]+\.ts\n/;
/** One alias, on a line of its own, opening with the system it belongs to. */
const ALIAS = /^ {2}\{ "id_system": "([a-z0-9_]+)", .*\},?$/;

/**
 * A league file's source as the Worker should carry it, or null to leave it as
 * it is. Throws on a file it does not recognize: were the package to lay its
 * data out another way, the build should stop rather than ship it whole or
 * ship a league without its teams.
 */
export function slimLeagueData(code: string): string | null {
  const holds = HOLDS.exec(code)?.[1];
  if (holds === "teams") return null;
  if (holds === "marks") return "export const marks = [];\n";
  if (holds !== "aliases")
    throw new Error("A league data file is not teams, aliases or marks: see slim-league-data.ts.");

  const lines = code.trimEnd().split("\n");
  const [opening, closing, exported] = [lines[1], lines.at(-3), lines.at(-1)];
  if (opening !== "var aliases = [" || closing !== "];" || exported !== "export { aliases };")
    throw new Error("A league's aliases are not laid out as slim-league-data.ts reads them.");
  const kept = lines.slice(2, -3).filter((line) => {
    const system = ALIAS.exec(line)?.[1];
    if (!system) throw new Error(`Not one alias to a line: ${line.slice(0, 80)}`);
    return KEPT_ID_SYSTEMS.has(system);
  });
  if (!kept.length) throw new Error("A league's aliases name none of the id systems kept.");
  return ["var aliases = [", ...kept, "];", "export { aliases };", ""].join("\n");
}
