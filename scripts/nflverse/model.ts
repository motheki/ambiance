import { readFile } from "node:fs/promises";
import { DDL, MODELS, VALIDATE_SQL } from "../../src/lib/football/sql";
import { identifier, type Database } from "./database";

export async function modelSource(name: string) {
  return readFile(new URL(`sql/${name}.sql`, import.meta.url), "utf8");
}
/** Substitute only internal identifiers/integers, never source text or credentials. */
export function stageSql(sql: string, stage: string) {
  if (!/^ambiance_build_[a-f0-9]+$/.test(stage))
    throw new Error("Invalid staging database");
  // Persistent intermediates live in the stage's main schema, so all work stays
  // in MotherDuck. Only owned schemas are copied to the serving database.
  return sql
    .replaceAll('"my_db".', `${identifier(stage)}.`)
    .replaceAll(/\bTEMP\s+(TABLE|VIEW|MACRO)\b/g, "$1");
}
export async function runModelFile(
  db: Database,
  stage: string,
  name: string,
  publication: string,
  checks: Record<string, number>,
  season?: number,
) {
  if (
    !/^[a-f0-9]{24}$/.test(publication) ||
    (season !== undefined &&
      (!Number.isInteger(season) || season < 1900 || season > 2200))
  )
    throw new Error("Invalid model parameters");
  const source = await modelSource(name);
  for (const statement of source.split(/\n-- statement\n/)) {
    const sql = stageSql(
      statement
        .replaceAll("{{publication}}", publication)
        .replaceAll("{{season}}", String(season)),
      stage,
    );
    if (sql.includes("undefined") || sql.includes("{{"))
      throw new Error("Unbound model parameter");
    const check = /-- check: ([^\n]+)/.exec(sql)?.[1];
    if (check) {
      const rows = await db.rows(sql);
      const failures = Number(Object.values(rows[0] ?? {})[0]);
      if (!Number.isFinite(failures) || failures !== 0)
        throw new Error(`Model check failed: ${check}`);
      checks[`${check}${season === undefined ? "" : `:${season}`}`] = failures;
    } else await db.run(sql);
  }
}
export async function buildModel(
  db: Database,
  stage: string,
  publication: string,
) {
  const checks: Record<string, number> = {};
  for (const sql of DDL) await db.run(stageSql(sql, stage));
  await runModelFile(db, stage, "before", publication, checks);
  const seasons = (
    await db.rows(
      "SELECT season FROM games UNION SELECT season FROM football_staging.players ORDER BY season",
    )
  ).map((r) => Number(r.season));
  if (!seasons.length) throw new Error("Serving model has no seasons");
  for (const season of seasons) {
    await runModelFile(db, stage, "season", publication, checks, season);
    for (const sql of MODELS)
      await db.run(stageSql(sql.replaceAll("$1", String(season)), stage));
  }
  await runModelFile(db, stage, "after", publication, checks);
  const failures = Number(
    Object.values((await db.rows(stageSql(VALIDATE_SQL, stage)))[0])[0],
  );
  if (failures !== 0) throw new Error("Application SQL contract failed");
  checks.app_contract = failures;
  await runModelFile(db, stage, "validate", publication, checks);
  for (const season of seasons)
    await runModelFile(
      db,
      stage,
      "validate-season",
      publication,
      checks,
      season,
    );
  return checks;
}
