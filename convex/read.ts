import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { MAX_SEASONS, bytes } from "./native";
import * as c from "./compact";
import { NflQuestionError } from "../src/lib/nfl-question-parser";
import { compactName } from "../src/lib/convex-model";
export type ActiveSeason = Doc<"footballGenerations"> & {
  metadata: NonNullable<Doc<"footballGenerations">["metadata"]>;
  root: string;
};
export class ReadBudget {
  private size = 0;
  private rows = 0;
  check<T>(rows: T[], limit: number): T[] {
    this.size += bytes(rows);
    this.rows += rows.length;
    if (rows.length > limit || this.rows > 12_000 || this.size > 8 * 1024 ** 2)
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
    if (
      !run ||
      run.state !== "active" ||
      !run.metadata ||
      !run.root ||
      run.season !== pointer.season
    )
      throw new Error("UNSUPPORTED_ACTIVE_SNAPSHOT");
    result.push({ ...run, metadata: run.metadata, root: run.root });
  }
  return result;
}
export class Snapshot {
  private cache = new Map<string, c.Content>();
  constructor(
    readonly ctx: QueryCtx,
    readonly ref: ActiveSeason,
    readonly budget = new ReadBudget(),
  ) {}
  async hash(hash: string): Promise<c.Content> {
    const cached = this.cache.get(hash);
    if (cached) return cached;
    const row = await this.ctx.db
      .query("footballContent")
      .withIndex("by_season_and_hash", (q) =>
        q.eq("season", this.ref.season).eq("hash", hash),
      )
      .unique();
    if (!row) throw new Error("BROKEN_MANIFEST");
    this.budget.check([row], 1);
    this.cache.set(hash, row.data);
    return row.data;
  }
  async get(key: string): Promise<c.Content | null> {
    const root = await this.hash(this.ref.root);
    if (root.kind !== "manifest" || root.version !== c.PROJECTION_VERSION)
      throw new Error("UNSUPPORTED_PROJECTION");
    const h = root.pages[c.shard(key)];
    if (!h) return null;
    const page = await this.hash(h);
    if (page.kind !== "index") throw new Error("BROKEN_MANIFEST");
    const entry = page.entries.find((e) => e.key === key);
    return entry ? this.hash(entry.hash) : null;
  }
  async pages(key: string): Promise<c.Content[]> {
    const list = await this.get(key);
    if (!list) return [];
    if (list.kind !== "list" || list.pages.length > 100)
      throw new Error("INVALID_LIST");
    const result: c.Content[] = [];
    for (const hash of list.pages) result.push(await this.hash(hash));
    return result;
  }
  async player(id: string) {
    const data = await this.get(`p/${id}`);
    return data?.kind === "player" ? data : null;
  }
  async team(id: string) {
    const data = await this.get(`t/${id}`);
    return data?.kind === "team" ? data : null;
  }
  async game(id: string) {
    const data = await this.get(`g/${id}`);
    return data?.kind === "game" ? data : null;
  }
  async teams() {
    const root = await this.hash(this.ref.root);
    if (root.kind !== "manifest" || root.teamIds.length > 64)
      throw new Error("BROKEN_MANIFEST");
    const result: Extract<c.Content, { kind: "team" }>[] = [];
    for (const id of root.teamIds) {
      const row = await this.team(id);
      if (row) result.push(row);
    }
    return result.sort((a, b) => a.team.id.localeCompare(b.team.id));
  }
  async games() {
    const pages = await this.pages("directory/games");
    return pages
      .flatMap((p) => (p.kind === "games" ? p.items : []))
      .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  }
  async players() {
    const result = [];
    for (let i = 0; i < c.SHARDS; i++)
      for (const page of await this.pages(`directory/players/${i}`))
        if (page.kind === "players")
          result.push(...page.items.map(c.unpackPlayer));
    return result.sort(
      (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
    );
  }
  async totals(id?: string): Promise<c.Total[]> {
    const result: c.Total[] = [];
    const buckets = id
      ? [c.shard(id)]
      : Array.from({ length: c.SHARDS }, (_, i) => i);
    for (const bucket of buckets)
      for (const page of await this.pages(`totals/${bucket}`))
        if (page.kind === "totals")
          result.push(...page.items.filter((p) => !id || p.playerId === id));
    return result;
  }
  async scope(id: string, type: number, team: string) {
    const total = (await this.totals(id))[0];
    const scope = total?.scopes.find(
      (s) => s.seasonType === type && s.scopeTeam === team,
    );
    const row = total && scope ? c.resolveScope(total, scope) : null;
    return row
      ? {
          ...row,
          metrics: c.expand(row.metrics),
          completeKeys: row.completeKeys.map(c.completeName),
        }
      : null;
  }
  async alias(kind: "player" | "game", alias: string) {
    const page = await this.get(`aliases/${c.shard(`${kind}/${alias}`)}`);
    return page?.kind === "aliases"
      ? (page.items.find((a) => a.kind === kind && a.alias === alias)?.target ??
          null)
      : null;
  }
  async postingSlice(key: string, offset: number, limit: number) {
    const list = await this.get(`search/${key}`);
    if (!list) return { ids: [], total: 0 };
    if (list.kind !== "list") throw new Error("INVALID_SEARCH_LIST");
    const ids: string[] = [];
    // Posting pages are fixed 50 IDs (<1KB), so offsets seek at retrieval level.
    for (
      let page = Math.floor(offset / 50);
      page < Math.ceil(Math.min(list.count, offset + limit) / 50);
      page++
    ) {
      const data = await this.hash(list.pages[page]);
      if (data.kind !== "postings") throw new Error("INVALID_SEARCH_PAGE");
      ids.push(
        ...data.ids.slice(
          Math.max(0, offset - page * 50),
          Math.min(50, offset + limit - page * 50),
        ),
      );
    }
    return { ids, total: list.count };
  }
  async names(query: string): Promise<c.SearchItem[]> {
    const compact = compactName(query);
    const grams = [
      ...new Set([query.slice(0, 3), compact.slice(0, 3)].filter(Boolean)),
    ];
    if (!grams.length)
      throw new NflQuestionError(
        "QUERY_TOO_BROAD",
        "Enter a player name or choose a team/position.",
      );
    const ids = new Set<string>();
    for (const gram of grams) {
      const page = await this.get(`matches/${c.shard(gram)}`);
      if (!page) continue;
      if (page.kind !== "matches") throw new Error("INVALID_SEARCH_LIST");
      const group = page.groups.find((g) => g.gram === gram);
      if (!group) continue;
      if (group.count > 1000)
        throw new NflQuestionError(
          "QUERY_TOO_BROAD",
          "This substring matches over 1,000 candidates. Use a longer name.",
        );
      for (const id of group.ids) ids.add(id);
    }
    if (ids.size > 1000)
      throw new NflQuestionError(
        "QUERY_TOO_BROAD",
        "This substring matches over 1,000 candidates. Use a longer name.",
      );
    const result: c.SearchItem[] = [];
    for (const bucket of new Set([...ids].map(c.shard))) {
      const page = await this.get(`names/${bucket}`);
      if (page?.kind === "search")
        result.push(
          ...page.items.filter(
            (p) =>
              ids.has(p.id) &&
              (p.folded.includes(query) ||
                (!!compact && p.compact.includes(compact))),
          ),
        );
    }
    return result;
  }
}
export function snapshots(
  ctx: QueryCtx,
  refs: ActiveSeason[],
  budget = new ReadBudget(),
) {
  return refs.map((ref) => new Snapshot(ctx, ref, budget));
}
export async function resolveId(
  readers: Snapshot[],
  kind: "player" | "game",
  alias: string,
) {
  const targets = new Set<string>();
  for (const reader of readers) {
    const target = await reader.alias(kind, alias);
    if (target) targets.add(target);
    if (targets.size > 1) return null;
  }
  return targets.size === 1 ? [...targets][0] : null;
}
export type GenerationId = Id<"footballGenerations">;
