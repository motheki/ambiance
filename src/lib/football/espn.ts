import { createHash } from "node:crypto";
import { NflError, validateNflSeason } from "../nflread";

export const SITE =
  "https://site.api.espn.com/apis/site/v2/sports/football/nfl";
export const CORE =
  "https://sports.core.api.espn.com/v2/sports/football/leagues/nfl";
export const RIGHTS =
  "ESPN upstream observations; no redistribution license asserted. Logos/headshots retain third-party rights.";
const HOSTS = new Set(["site.api.espn.com", "sports.core.api.espn.com"]);
export function sourceUrl(input: string): string {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new NflError("INVALID_SOURCE", 400);
  }
  if (
    !HOSTS.has(url.hostname) ||
    !["http:", "https:"].includes(url.protocol) ||
    url.port ||
    url.username ||
    url.password ||
    url.hash
  )
    throw new NflError("INVALID_SOURCE", 400);
  if (!(
    url.pathname.startsWith("/apis/site/v2/sports/football/nfl/") ||
    url.pathname.startsWith("/v2/sports/football/leagues/nfl/")
  ))
    throw new NflError("INVALID_SOURCE", 400);
  url.protocol = "https:";
  return url.href;
}
export function espnId(value: unknown): string {
  if (typeof value !== "string" || !/^\d{1,12}$/.test(value))
    throw new NflError("INVALID_ID", 400);
  return value;
}
export function eventIndexUrl(season: number, seasonType: number): string {
  validateNflSeason(season);
  if (![1, 2, 3].includes(seasonType))
    throw new NflError("INVALID_SEASON_TYPE", 400);
  return `${CORE}/seasons/${season}/types/${seasonType}/events`;
}
export interface RawDocument {
  url: string;
  retrievedAt: string;
  hash: string;
  status: number;
  payload: unknown;
}
export class SourceUnavailable extends NflError {
  constructor(public readonly sourceStatus: number) {
    super(sourceStatus === 404 ? "SOURCE_UNSUPPORTED" : "SOURCE_DENIED");
  }
}
export interface FetchOptions {
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  deadline?: number;
  maxRequests?: number;
  intervalMs?: number;
}
/** Sequential use, bounded bodies/time/retries; never redirects or follows private refs. */
export function createEspnClient(options: FetchOptions = {}) {
  const now = options.now ?? Date.now;
  const sleep =
    options.sleep ??
    ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const deadline = options.deadline ?? now() + 150_000;
  const documents: RawDocument[] = [];
  let requests = 0,
    nextRequest = 0,
    stopped = false,
    totalBytes = 0;
  async function get(input: string): Promise<unknown> {
    const url = sourceUrl(input);
    if (stopped) throw new NflError("SOURCE_DENIED");
    for (let attempt = 0; attempt < 4; attempt++) {
      if (++requests > (options.maxRequests ?? 100) || now() + 1000 >= deadline)
        throw new NflError("SOURCE_BUDGET");
      await sleep(Math.max(0, nextRequest - now()));
      if (now() + 1000 >= deadline) throw new NflError("SOURCE_BUDGET");
      nextRequest = now() + Math.max(350, options.intervalMs ?? 350);
      const response = await (options.fetch ?? fetch)(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(
          Math.max(1, Math.min(12_000, deadline - now())),
        ),
        headers: {
          Accept: "application/json",
          "User-Agent": "ambiance-football/1.0",
        },
      });
      if (
        response.status === 403 ||
        response.status === 401 ||
        response.status === 404
      ) {
        await response.body?.cancel();
        documents.push({
          url,
          retrievedAt: new Date(now()).toISOString(),
          hash: "",
          status: response.status,
          payload: null,
        });
        if (response.status !== 404) stopped = true;
        throw new SourceUnavailable(response.status);
      }
      if (response.status === 429 || response.status >= 500) {
        await response.body?.cancel();
        const retry = response.headers.get("retry-after");
        const seconds =
          retry && /^\d+$/.test(retry)
            ? Number(retry) * 1000
            : retry
              ? Date.parse(retry) - now()
              : 0;
        const delay = Math.max(
          1000 * 2 ** attempt,
          Number.isFinite(seconds) ? seconds : 0,
        );
        if (attempt === 3 || delay > 30_000 || now() + delay + 1000 >= deadline)
          throw new NflError("SOURCE_BACKOFF");
        await sleep(delay);
        continue;
      }
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw new NflError("SOURCE_RESPONSE");
      }
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.byteLength;
          totalBytes += value.byteLength;
          if (size > 8 * 1024 * 1024 || totalBytes > 32 * 1024 * 1024)
            throw new NflError("SOURCE_TOO_LARGE");
          chunks.push(value);
        }
      } finally {
        await reader.cancel().catch(() => {});
      }
      const text = Buffer.concat(chunks).toString("utf8");
      let payload: unknown;
      try {
        payload = JSON.parse(text);
      } catch {
        throw new NflError("SOURCE_JSON");
      }
      documents.push({
        url,
        retrievedAt: new Date(now()).toISOString(),
        hash: createHash("sha256").update(text).digest("hex"),
        status: response.status,
        payload,
      });
      return payload;
    }
    throw new NflError("SOURCE_RESPONSE");
  }
  return {
    get,
    documents,
    get requestCount() {
      return requests;
    },
  };
}
export type EspnClient = ReturnType<typeof createEspnClient>;
export function record(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new NflError("SOURCE_SHAPE");
  return input as Record<string, unknown>;
}
export function list(input: unknown): unknown[] {
  return Array.isArray(input) ? input : [];
}
export function text(input: unknown): string | null {
  return typeof input === "string" && input.trim() ? input.trim() : null;
}
/** Full index validation. A truncated/repeated/changing page never becomes complete. */
export async function paginatedRefs(
  client: Pick<EspnClient, "get">,
  input: string,
  maxPages = 20,
): Promise<string[]> {
  const refs: string[] = [];
  let expected: number | undefined;
  let pages = 1;
  for (let page = 1; page <= pages; page++) {
    const url = new URL(sourceUrl(input));
    url.searchParams.set("limit", "100");
    url.searchParams.set("page", String(page));
    const body = record(await client.get(url.href));
    const count = body.count,
      pageCount = body.pageCount;
    if (
      !Number.isSafeInteger(count) ||
      Number(count) < 0 ||
      !Number.isSafeInteger(pageCount) ||
      Number(pageCount) < 0 ||
      Number(pageCount) > maxPages ||
      body.pageIndex !== page ||
      !Array.isArray(body.items) ||
      !Number.isSafeInteger(body.pageSize) ||
      Number(body.pageSize) < 1 ||
      body.items.length > Number(body.pageSize)
    )
      throw new NflError("SOURCE_PAGINATION");
    if (
      expected !== undefined &&
      (expected !== count || pages !== Math.max(1, Number(pageCount)))
    )
      throw new NflError("SOURCE_INDEX_CHANGED");
    expected = Number(count);
    pages = Math.max(1, Number(pageCount));
    if (
      Number(count) > 0 &&
      Number(pageCount) !== Math.ceil(Number(count) / Number(body.pageSize))
    )
      throw new NflError("SOURCE_PAGINATION");
    for (const item of body.items)
      refs.push(sourceUrl(String(record(item).$ref)));
  }
  if (refs.length !== expected || new Set(refs).size !== refs.length)
    throw new NflError("SOURCE_COUNT_MISMATCH");
  return refs;
}
export async function discoverSeasons(
  client: Pick<EspnClient, "get">,
): Promise<number[]> {
  const refs = await paginatedRefs(client, `${CORE}/seasons`);
  const years = refs.map((ref) => {
    const match = new URL(ref).pathname.match(/\/seasons\/(\d{4})$/);
    if (!match) throw new NflError("SOURCE_SHAPE");
    return validateNflSeason(Number(match[1]));
  });
  if (new Set(years).size !== years.length)
    throw new NflError("SOURCE_COUNT_MISMATCH");
  return years.sort((a, b) => b - a);
}
