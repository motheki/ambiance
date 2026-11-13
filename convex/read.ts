import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { MAX_SEASONS, bytes } from "./native";
import { NflQuestionError } from "../src/lib/nfl-question-parser";

export type ActiveSeason = Doc<"footballGenerations"> & {
  metadata: NonNullable<Doc<"footballGenerations">["metadata"]>;
};
export class ReadBudget {
  private bytes = 0;
  private rows = 0;
  check<T>(rows: T[], limit: number): T[] {
    this.bytes += bytes(rows);
    this.rows += rows.length;
    if (rows.length > limit || this.rows > 12_000 || this.bytes > 8 * 1024 * 1024)
      throw new NflQuestionError(
        "QUERY_TOO_BROAD",
        "This request exceeds the read budget. Specify a season or a full player name.",
      );
    return rows;
  }
}
export async function activeSeasons(ctx: QueryCtx): Promise<ActiveSeason[]> {
  const pointers = await ctx.db
    .query("footballSeasons")
    .withIndex("by_season")
    .order("desc")
    .take(MAX_SEASONS + 1);
  if (pointers.length > MAX_SEASONS) throw new Error("SEASON_LIMIT");
  const result: ActiveSeason[] = [];
  for (const pointer of pointers) {
    if (!pointer.active) continue;
    const run = await ctx.db.get(pointer.active);
    if (!run || run.state !== "active" || !run.metadata || run.season !== pointer.season)
      throw new Error("INVALID_ACTIVE_GENERATION");
    result.push({ ...run, metadata: run.metadata });
  }
  return result;
}
export async function seasonPlayers(
  ctx: QueryCtx,
  generation: Id<"footballGenerations">,
  budget = new ReadBudget(),
) {
  return budget
    .check(
      await ctx.db
        .query("footballPlayers")
        .withIndex("by_generation_and_key", (q) => q.eq("generation", generation))
        .take(4001),
      4000,
    )
    .sort(
      (a, b) => a.player.name.localeCompare(b.player.name) || a.playerId.localeCompare(b.playerId),
    );
}
export async function seasonTeams(
  ctx: QueryCtx,
  generation: Id<"footballGenerations">,
  budget = new ReadBudget(),
) {
  return budget.check(
    await ctx.db
      .query("footballTeams")
      .withIndex("by_generation_and_key", (q) => q.eq("generation", generation))
      .take(65),
    64,
  );
}
export async function seasonGames(
  ctx: QueryCtx,
  generation: Id<"footballGenerations">,
  budget = new ReadBudget(),
) {
  return budget
    .check(
      await ctx.db
        .query("footballGames")
        .withIndex("by_generation_and_key", (q) => q.eq("generation", generation))
        .take(601),
      600,
    )
    .sort((a, b) => a.game.date.localeCompare(b.game.date) || a.gameId.localeCompare(b.gameId));
}
export async function playerSeasons(
  ctx: QueryCtx,
  refs: ActiveSeason[],
  id: string,
  budget = new ReadBudget(),
) {
  const result: Doc<"footballPlayers">[] = [];
  for (const ref of refs) {
    const row = await ctx.db
      .query("footballPlayers")
      .withIndex("by_playerId_and_generation", (q) =>
        q.eq("playerId", id).eq("generation", ref._id),
      )
      .unique();
    if (row) result.push(row);
  }
  return budget.check(result, MAX_SEASONS);
}
export async function resolveId(
  ctx: QueryCtx,
  refs: ActiveSeason[],
  kind: "player" | "game",
  alias: string,
): Promise<string | null> {
  const targets = new Set<string>();
  for (const ref of refs) {
    const rows = await ctx.db
      .query("footballNativeAliases")
      .withIndex("by_generation_and_kind_and_alias", (q) =>
        q.eq("generation", ref._id).eq("kind", kind).eq("alias", alias),
      )
      .take(2);
    for (const row of rows) targets.add(row.target);
    if (targets.size > 1 || rows.length > 1) return null;
  }
  return targets.size === 1 ? [...targets][0] : null;
}
