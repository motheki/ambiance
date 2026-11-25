/** Publish a modeled season: measure it, skip when unchanged, otherwise write a
 * new generation in bounded batches and flip the season to it. Runtime-neutral
 * so it is testable without the Node-only acquisition layer. */
import { v, type Infer } from "convex/values";
import { internal } from "../_generated/api";
import type { ActionCtx } from "../_generated/server";
import { MODEL_VERSION, type SeasonModel } from "./model";

/** Well under the 16 MiB / 8,192-document / 1 s mutation limits. */
export const TEAM_BATCH = 40;
export const PLAYER_BATCH = 400;
export const GAME_BATCH = 400;
/** Box scores are batched by size: well under the 16 MiB argument/write limit. */
export const BOX_BATCH_BYTES = 2 * 1024 * 1024;
export const BOX_BATCH = 200;
const HASH_CHUNK = 1 << 20;

export const refreshResult = v.object({
  season: v.number(),
  outcome: v.union(v.literal("published"), v.literal("noop"), v.literal("planned")),
  generation: v.union(v.string(), v.null()),
  fingerprint: v.string(),
  teams: v.number(),
  players: v.number(),
  games: v.number(),
  boxes: v.number(),
  documents: v.number(),
  bytes: v.number(),
  poll: v.union(v.string(), v.null()),
  fbsGames: v.number(),
  fbsBoxScoreGames: v.number(),
});
export type RefreshResult = Infer<typeof refreshResult>;

const encoder = new TextEncoder();
const size = (value: unknown) => encoder.encode(JSON.stringify(value)).length;

/** Content identity of a modeled season and its approximate stored size. The
 * hash is chained over ~1 MiB chunks so the season is never held twice. */
export async function measure(model: SeasonModel) {
  let digest = encoder.encode(`cfb:${MODEL_VERSION}:${model.season}`);
  let pending: string[] = [];
  let pendingLength = 0;
  let bytes = 0;
  const flush = async () => {
    const chunk = encoder.encode(pending.join("\n"));
    bytes += chunk.length - Math.max(0, pending.length - 1);
    const joined = new Uint8Array(digest.length + chunk.length);
    joined.set(digest);
    joined.set(chunk, digest.length);
    digest = new Uint8Array(await crypto.subtle.digest("SHA-256", joined));
    pending = [];
    pendingLength = 0;
  };
  for (const doc of [
    model.overview,
    model.leaders,
    ...model.teams,
    ...model.players,
    ...model.games,
    ...model.boxes,
  ]) {
    const json = JSON.stringify(doc);
    pending.push(json);
    pendingLength += json.length;
    if (pendingLength >= HASH_CHUNK) await flush();
  }
  if (pending.length) await flush();
  return {
    fingerprint: [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join(""),
    bytes,
    documents:
      model.teams.length + model.players.length + model.games.length + model.boxes.length + 2,
  };
}

function* batches<T>(items: T[], count: number, maxBytes = Infinity) {
  let batch: T[] = [];
  let bytes = 0;
  for (const item of items) {
    const itemBytes = maxBytes === Infinity ? 0 : size(item);
    if (batch.length && (batch.length >= count || bytes + itemBytes > maxBytes)) {
      yield batch;
      batch = [];
      bytes = 0;
    }
    batch.push(item);
    bytes += itemBytes;
  }
  if (batch.length) yield batch;
}

export async function publishModel(
  ctx: Pick<ActionCtx, "runMutation">,
  model: SeasonModel,
  dryRun: boolean,
): Promise<RefreshResult> {
  const { overview, season } = model;
  // A season with results but no box scores is a failed download, not a season
  // without statistics. Never replace a published season with one.
  if (overview.fbsGames > 0 && overview.fbsBoxScoreGames === 0)
    throw new Error("CFB_BOX_SCORES_UNAVAILABLE");
  if (!model.teams.length) throw new Error("CFB_TEAMS_UNAVAILABLE");
  const measured = await measure(model);
  const result = {
    season,
    fingerprint: measured.fingerprint,
    teams: model.teams.length,
    players: model.players.length,
    games: model.games.length,
    boxes: model.boxes.length,
    documents: measured.documents,
    bytes: measured.bytes,
    poll: overview.poll ? `${overview.poll.name} · ${overview.poll.label}` : null,
    fbsGames: overview.fbsGames,
    fbsBoxScoreGames: overview.fbsBoxScoreGames,
  };
  if (dryRun) return { ...result, outcome: "planned", generation: null };
  const started = await ctx.runMutation(internal.cfb.store.begin, {
    season,
    fingerprint: measured.fingerprint,
    expected: {
      teams: model.teams.length,
      players: model.players.length,
      games: model.games.length,
      boxes: model.boxes.length,
    },
  });
  if (started.outcome === "busy") throw new Error("CFB_REFRESH_IN_PROGRESS");
  if (started.outcome === "noop")
    return { ...result, outcome: "noop", generation: started.generation };
  const { generation } = started;
  try {
    for (const docs of batches(model.teams, TEAM_BATCH))
      await ctx.runMutation(internal.cfb.store.writeTeams, {
        generation,
        docs,
        bytes: size(docs),
      });
    for (const docs of batches(model.players, PLAYER_BATCH))
      await ctx.runMutation(internal.cfb.store.writePlayers, {
        generation,
        docs,
        bytes: size(docs),
      });
    for (const docs of batches(model.games, GAME_BATCH))
      await ctx.runMutation(internal.cfb.store.writeGames, {
        generation,
        docs,
        bytes: size(docs),
      });
    for (const docs of batches(model.boxes, BOX_BATCH, BOX_BATCH_BYTES))
      await ctx.runMutation(internal.cfb.store.writeBoxes, {
        generation,
        docs,
        bytes: size(docs),
      });
    await ctx.runMutation(internal.cfb.store.publish, {
      generation,
      overview,
      leaders: model.leaders,
      bytes: size(overview) + size(model.leaders),
    });
  } catch (error) {
    await ctx.runMutation(internal.cfb.store.fail, { generation });
    throw error;
  }
  return { ...result, outcome: "published", generation };
}
