import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { MAX_SEASONS } from "./native";
import {
  decodedContentBytes,
  nativeBytes,
  unpackStoredContent,
  type StoredContent,
} from "./content_codec";
import * as c from "./compact";
import { parsePlayerBloom } from "./player_bloom";
import { NflQuestionError } from "../src/lib/nfl-question-parser";
import { compactName } from "../src/lib/convex-model";
export type ActiveSeason = Doc<"footballGenerations"> & {
  metadata: NonNullable<Doc<"footballGenerations">["metadata"]>;
  root: string;
};
// Limit in-flight reads while preserving input order and the shared read budget.
export async function readMany<T, R>(
  items: readonly T[],
  read: (item: T) => Promise<R>,
): Promise<R[]> {
  const result: R[] = [];
  for (let offset = 0; offset < items.length; offset += 8)
    result.push(...(await Promise.all(items.slice(offset, offset + 8).map(read))));
  return result;
}
export class ReadBudget {
  private size = 0;
  private rows = 0;
  private decodedSize = 0;
  decoded(data: StoredContent) {
    const size = decodedContentBytes(data);
    if (!Number.isSafeInteger(size) || size < 0 || (this.decodedSize += size) > 8 * 1024 ** 2)
      throw new NflQuestionError(
        "QUERY_TOO_BROAD",
        "This request exceeds the decoded read budget.",
      );
  }
  check<T>(rows: T[], limit: number): T[] {
    this.size += nativeBytes(rows);
    this.rows += rows.length;
    if (rows.length > limit || this.rows > 12_000 || this.size > 8 * 1024 ** 2)
      throw new NflQuestionError(
        "QUERY_TOO_BROAD",
        "This request exceeds the read budget. Specify a season or a full player name.",
      );
    return rows;
  }
}
export type SeasonPointer = {
  season: number;
  active: Id<"footballGenerations">;
  /** Profile-row format built for `active` (nflverse/profiles); absent when
   * the rows have not been built for this snapshot. */
  profiles?: number;
};
/** Every published season and its active snapshot, newest first, from the
 * season control documents. One document per season, each with its refresh
 * checkpoint: the catalog document exists so readers need not do this. */
export async function publishedSeasons(ctx: QueryCtx): Promise<SeasonPointer[]> {
  const pointers = await ctx.db
    .query("footballSeasons")
    .withIndex("by_season")
    .order("desc")
    .take(MAX_SEASONS + 1);
  if (pointers.length > MAX_SEASONS) throw new Error("SEASON_LIMIT");
  return pointers.flatMap(({ season, active }) => (active ? [{ season, active }] : []));
}
// Choices need only publication pointers, never the full generation receipts.
// The catalog is one small document kept by publication (nflverse/storage); a
// deployment that has not published since it was introduced has none yet and
// is answered from the control documents.
export async function seasonCatalog(ctx: QueryCtx): Promise<SeasonPointer[]> {
  const catalog = await ctx.db.query("footballCatalog").first();
  if (catalog) {
    if (catalog.seasons.length > MAX_SEASONS) throw new Error("SEASON_LIMIT");
    return catalog.seasons;
  }
  return publishedSeasons(ctx);
}
/** The snapshot a season publishes now, for a writer that must not outlive it.
 * Answered from the catalog, which changes only when a season is published.
 * The season's control document also holds its byte accounting, and cleanup
 * rewrites that in every batch for a while after a publication: a mutation
 * that read the snapshot there conflicted with each of those writes and failed
 * once its retries ran out. A deployment with no catalog yet, and a season the
 * catalog does not list, are answered from the control document. */
export async function publishedGeneration(
  ctx: QueryCtx,
  season: number,
): Promise<Id<"footballGenerations"> | null> {
  const catalog = await ctx.db.query("footballCatalog").first();
  const listed = catalog?.seasons.find((row) => row.season === season);
  if (listed) return listed.active;
  const pointer = await ctx.db
    .query("footballSeasons")
    .withIndex("by_season", (q) => q.eq("season", season))
    .unique();
  return pointer?.active ?? null;
}
export async function loadSeason(ctx: QueryCtx, pointer: SeasonPointer): Promise<ActiveSeason> {
  const run = await ctx.db.get(pointer.active);
  if (!run || run.state !== "active" || !run.metadata || !run.root || run.season !== pointer.season)
    throw new Error("UNSUPPORTED_ACTIVE_SNAPSHOT");
  return { ...run, metadata: run.metadata, root: run.root };
}
// An explicit missing season stays missing; only an omitted season selects latest.
export async function activeSeason(
  ctx: QueryCtx,
  requested?: number,
): Promise<ActiveSeason | null> {
  const pointer =
    requested === undefined
      ? (await seasonCatalog(ctx))[0]
      : await ctx.db
          .query("footballSeasons")
          .withIndex("by_season", (q) => q.eq("season", requested))
          .unique();
  return pointer?.active
    ? loadSeason(ctx, { season: pointer.season, active: pointer.active })
    : null;
}
// Only callers whose response genuinely needs every season should hydrate all.
export async function activeSeasons(ctx: QueryCtx): Promise<ActiveSeason[]> {
  return readMany(await seasonCatalog(ctx), (pointer) => loadSeason(ctx, pointer));
}
export class Snapshot {
  private cache = new Map<string, Promise<c.Content>>();
  private playerFilter?: ReturnType<typeof parsePlayerBloom>;
  constructor(
    readonly ctx: QueryCtx,
    readonly ref: ActiveSeason,
    readonly budget = new ReadBudget(),
  ) {}
  async hash(hash: string): Promise<c.Content> {
    const cached = this.cache.get(hash);
    if (cached) return cached;
    const pending = this.loadHash(hash);
    this.cache.set(hash, pending);
    return pending;
  }
  private async loadHash(hash: string): Promise<c.Content> {
    const row = await this.ctx.db
      .query("footballContent")
      .withIndex("by_season_and_hash", (q) => q.eq("season", this.ref.season).eq("hash", hash))
      .unique();
    if (!row) throw new Error("BROKEN_MANIFEST");
    this.budget.check([row], 1);
    this.budget.decoded(row.data);
    if (row.hash !== hash) throw new Error("CONTENT_HASH_MISMATCH");
    return unpackStoredContent(row.data, row);
  }
  private async manifest() {
    const root = await this.hash(this.ref.root);
    if (
      root.kind !== "manifest" ||
      !c.readableProjection(root.version) ||
      root.pages.length !== c.SHARDS
    )
      throw new Error("UNSUPPORTED_PROJECTION");
    return root;
  }
  private mayHavePlayer(root: Extract<c.Content, { kind: "manifest" }>, id: string) {
    if (root.version !== 3 || root.playerBloom === undefined) return true;
    // Parse once per snapshot, only after hash() verified the manifest identity.
    // Malformed filters throw: never turn corrupt metadata into a missing player.
    this.playerFilter ??= parsePlayerBloom(root.playerBloom);
    return this.playerFilter(id);
  }
  async get(key: string): Promise<c.Content | null> {
    const root = await this.manifest();
    // Preserve the generic p/<id> API too; all consumers see logical records.
    if (root.version === 3 && key.startsWith("p/")) {
      const id = key.slice(2);
      if (!this.mayHavePlayer(root, id)) return null;
      let page = await this.get(`details/${c.detailShard(id)}`);
      for (let depth = 0; page?.kind === "detailIndex"; depth++) {
        if (depth >= c.MAX_DETAIL_DEPTH || page.pages.length !== 2)
          throw new Error("INVALID_DETAIL_INDEX");
        const child = page.pages[c.detailBranch(id, depth)];
        page = child ? await this.hash(child) : null;
      }
      if (!page) return null;
      if (page.kind !== "details") throw new Error("INVALID_DETAIL_PAGE");
      return page.items.find((row) => row.player.id === id) ?? null;
    }
    const h = root.pages[c.shard(key)];
    if (!h) return null;
    const page = await this.hash(h);
    if (page.kind !== "index") throw new Error("BROKEN_MANIFEST");
    const entry = page.entries.find((e) => e.key === key);
    return entry ? this.hash(entry.hash) : null;
  }
  /** The projection version of this snapshot's manifest. */
  async projection(): Promise<number> {
    return (await this.manifest()).version;
  }
  /** Every player detail of one detail shard (projection 3): a build reads
   * whole shards instead of looking players up one by one. */
  async details(shard: number) {
    const items: Extract<c.Content, { kind: "player" }>[] = [];
    const walk = async (page: c.Content | null, depth: number): Promise<void> => {
      if (!page) return;
      if (page.kind === "details") {
        items.push(...page.items);
        return;
      }
      if (page.kind !== "detailIndex" || depth >= c.MAX_DETAIL_DEPTH || page.pages.length !== 2)
        throw new Error("INVALID_DETAIL_INDEX");
      for (const child of page.pages) if (child) await walk(await this.hash(child), depth + 1);
    };
    await walk(await this.get(`details/${shard}`), 0);
    return items;
  }
  async pages(key: string): Promise<c.Content[]> {
    const list = await this.get(key);
    if (!list) return [];
    if (list.kind !== "list" || list.pages.length > 100) throw new Error("INVALID_LIST");
    return readMany(list.pages, (hash) => this.hash(hash));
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
    if (root.kind !== "manifest" || !c.readableProjection(root.version) || root.teamIds.length > 64)
      throw new Error("BROKEN_MANIFEST");
    const rows = await readMany(root.teamIds, (id) => this.team(id));
    return rows.filter((row) => row !== null).sort((a, b) => a.team.id.localeCompare(b.team.id));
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
        if (page.kind === "players") result.push(...page.items.map(c.unpackPlayer));
    return result.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }
  async totals(id?: string): Promise<c.Total[]> {
    if (id && !this.mayHavePlayer(await this.manifest(), id)) return [];
    const result: c.Total[] = [];
    const buckets = id ? [c.shard(id)] : Array.from({ length: c.SHARDS }, (_, i) => i);
    for (const bucket of buckets)
      for (const page of await this.pages(`totals/${bucket}`))
        if (page.kind === "totals")
          result.push(...page.items.filter((p) => !id || p.playerId === id));
    return result;
  }
  async scope(id: string, type: number, team: string) {
    const total = (await this.totals(id))[0];
    const scope = total?.scopes.find((s) => s.seasonType === type && s.scopeTeam === team);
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
      ? (page.items.find((a) => a.kind === kind && a.alias === alias)?.target ?? null)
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
    const grams = [...new Set([query.slice(0, 3), compact.slice(0, 3)].filter(Boolean))];
    if (!grams.length)
      throw new NflQuestionError(
        "QUERY_TOO_BROAD",
        "Enter a player name or choose a team/position.",
      );
    const groups = new Map<string, { ids: string[]; count: number } | null>();
    const groupFor = async (gram: string) => {
      if (groups.has(gram)) return groups.get(gram);
      const page = await this.get(`matches/${c.shard(gram)}`);
      if (page && page.kind !== "matches") throw new Error("INVALID_SEARCH_LIST");
      const group = page?.groups.find((g) => g.gram === gram) ?? null;
      groups.set(gram, group);
      return group;
    };
    const ids = new Set<string>();
    for (const gram of grams) {
      const group = await groupFor(gram);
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
    // Existing projections index EVERY substring gram, not just prefixes. Before
    // decoding name shards for all the Toms, intersect with the suffix postings.
    // Keep the original prefix/union caps. A saturated suffix omits its IDs, so
    // it cannot safely narrow candidates; fall back to the bounded prefix set.
    if (ids.size && (query.length > 3 || compact.length > 3)) {
      const suffixes = new Set([query.slice(-3), compact.slice(-3)].filter(Boolean));
      const suffixIds = new Set<string>();
      let complete = true;
      for (const gram of suffixes) {
        const group = await groupFor(gram);
        if (group && group.count > 1000) {
          complete = false;
          break;
        }
        for (const id of group?.ids ?? []) suffixIds.add(id);
      }
      if (complete) for (const id of ids) if (!suffixIds.has(id)) ids.delete(id);
    }
    const result: c.SearchItem[] = [];
    for (const bucket of new Set([...ids].map(c.shard))) {
      const page = await this.get(`names/${bucket}`);
      if (page?.kind === "search")
        result.push(
          ...page.items.filter(
            (p) =>
              ids.has(p.id) &&
              (p.folded.includes(query) || (!!compact && p.compact.includes(compact))),
          ),
        );
    }
    return result;
  }
}
export function snapshots(ctx: QueryCtx, refs: ActiveSeason[], budget = new ReadBudget()) {
  return refs.map((ref) => new Snapshot(ctx, ref, budget));
}
export async function resolveId(readers: Snapshot[], kind: "player" | "game", alias: string) {
  const targets = new Set<string>();
  for (const reader of readers) {
    const target = await reader.alias(kind, alias);
    if (target) targets.add(target);
    if (targets.size > 1) return null;
  }
  return targets.size === 1 ? [...targets][0] : null;
}
export type GenerationId = Id<"footballGenerations">;
