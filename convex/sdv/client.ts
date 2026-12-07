"use node";
import { AsyncLocalStorage } from "node:async_hooks";
import sdv, { configure } from "sportsdataverse";

/** The single acquisition library. Every upstream byte (ESPN and release assets)
 * is requested by sportsdataverse; this module only supplies its transport, so
 * the action's injected fetch, abort signal, host allow-list and size cap apply
 * to the library's own requests. Offline tests inject a fetch; nothing here
 * reads credentials, and no request carries any. */
/** What one acquisition read, so a later run can ask whether any of it changed
 * without downloading it again: the validator of every release asset, and the
 * hosts of every other request (which have no validator to compare). */
export type SourceRecord = {
  assets: Map<string, string | null>;
  otherHosts: Set<string>;
};
export const sourceRecord = (): SourceRecord => ({
  assets: new Map(),
  otherHosts: new Set(),
});
type Scope = {
  fetcher: typeof fetch;
  signal?: AbortSignal;
  record?: SourceRecord;
};
const scope = new AsyncLocalStorage<Scope>();
/** Release assets are requested from here and served by GitHub's asset CDN. */
const ASSET_HOST = "github.com";
/** A strong validator identifies the asset's bytes; a weak one does not. */
const strong = (etag: string | null): etag is string => !!etag && /^"[^"]+"$/.test(etag);

// The library's other providers were measured against the same games and left
// off: NFL.com needs a minted token and Fox Sports an API key, which this
// transport never sends; CBS Sports lists none of its game ids; Yahoo's
// scoreboard answers 404.
const HOSTS = new Set([
  "site.api.espn.com",
  "sports.core.api.espn.com",
  "site.web.api.espn.com",
  "cdn.espn.com",
  "api.on3.com",
  "github.com",
  "release-assets.githubusercontent.com",
  "objects.githubusercontent.com",
]);
/** Largest response accepted from any source (a season of play-by-play). */
export const RESPONSE_BYTES = 80 * 1024 ** 2;

function allowed(url: string) {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port)
    throw new Error("UNEXPECTED_SOURCE_URL");
  if (!HOSTS.has(parsed.hostname)) throw new Error("UNEXPECTED_SOURCE_URL");
}
/** Read a body under the size cap as it arrives. A missing or understated
 * Content-Length must not let a response exhaust the action's memory. */
async function body(response: Response): Promise<ArrayBuffer> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > RESPONSE_BYTES) {
    await response.body?.cancel();
    throw new Error("SOURCE_TOO_LARGE");
  }
  if (!response.body) return new ArrayBuffer(0);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((bytes += value.byteLength) > RESPONSE_BYTES) throw new Error("SOURCE_TOO_LARGE");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const whole = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) {
    whole.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return whole.buffer;
}
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 3;

type TransportRequest = {
  method: "GET" | "POST";
  url: string;
  query?: Record<string, unknown>;
  headers?: Record<string, string>;
  timeoutMs?: number;
  responseType?: "json" | "text" | "arraybuffer";
};
/** sportsdataverse Transport: resolve for any HTTP status, reject only when no
 * response arrived. Retries and error classification stay in the library. */
async function transport(request: TransportRequest) {
  const current = scope.getStore();
  if (!current) throw new Error("SDV_SCOPE_REQUIRED");
  if (request.method !== "GET") throw new Error("UNEXPECTED_SOURCE_METHOD");
  const url = new URL(request.url);
  for (const [key, value] of Object.entries(request.query ?? {})) {
    if (value === undefined || value === null) continue;
    for (const item of Array.isArray(value) ? value : [value])
      url.searchParams.append(key, String(item));
  }
  const timeout = AbortSignal.timeout(request.timeoutMs ?? 30_000);
  const signal = current.signal ? AbortSignal.any([current.signal, timeout]) : timeout;
  // Follow redirects by hand: every hop is checked against the allow-list
  // BEFORE it is requested. Release downloads redirect to GitHub's asset CDN.
  let target = url.href;
  let response: Response | undefined;
  for (let hop = 0; ; hop++) {
    allowed(target);
    response = await current.fetcher(target, {
      method: "GET",
      headers: request.headers,
      redirect: "manual",
      credentials: "omit",
      cache: "no-store",
      signal,
    });
    if (!REDIRECTS.has(response.status)) break;
    const location = response.headers.get("location");
    await response.body?.cancel();
    if (!location || hop === MAX_REDIRECTS) throw new Error("SOURCE_REDIRECT_LIMIT");
    const next = new URL(location, target);
    // ESPN answers a missing page with a cleartext redirect to its own host.
    // Upgrade it rather than refuse it: the host is still checked, and the
    // library then classifies the page as "no data" exactly as before.
    if (next.protocol === "http:" && HOSTS.has(next.hostname) && !next.port)
      next.protocol = "https:";
    target = next.href;
  }
  const headers: Record<string, string> = {};
  response.headers.forEach((value, key) => (headers[key.toLowerCase()] = value));
  if (current.record) {
    if (url.hostname !== ASSET_HOST) current.record.otherHosts.add(url.hostname);
    else {
      const etag = response.headers.get("etag");
      // Anything but a complete, strongly validated file cannot be compared later.
      current.record.assets.set(url.href, response.status === 200 && strong(etag) ? etag : null);
    }
  }
  const bytes = await body(response);
  let data: unknown = bytes;
  if (request.responseType !== "arraybuffer") {
    const text = new TextDecoder().decode(bytes);
    data = text;
    if (request.responseType !== "text")
      try {
        data = JSON.parse(text);
      } catch {
        // The library classifies a non-JSON 2xx body itself.
      }
  }
  return {
    status: response.status,
    headers,
    data,
    url: response.url || url.href,
  };
}
configure({ transport });

/** Run library calls with this action's fetch and cancellation. */
export function withSdv<T>(
  fetcher: typeof fetch,
  signal: AbortSignal | undefined,
  run: () => Promise<T>,
  record?: SourceRecord,
) {
  return scope.run({ fetcher, signal, record }, run);
}
/** Whether every recorded release asset still has the validator it had when it
 * was downloaded. Header-only: one HEAD per redirect hop, each hop checked
 * against the allow-list first. Anything unexpected answers "changed", which
 * costs a full refresh and never a missed one. */
export async function assetsUnchanged(
  assets: readonly { url: string; etag: string }[],
  fetcher: typeof fetch,
  signal: AbortSignal,
): Promise<boolean> {
  if (!assets.length) return false;
  for (const asset of assets) {
    if (!strong(asset.etag) || new URL(asset.url).hostname !== ASSET_HOST) return false;
    let target = asset.url;
    for (let hop = 0; ; hop++) {
      allowed(target);
      const response = await fetcher(target, {
        method: "HEAD",
        redirect: "manual",
        credentials: "omit",
        cache: "no-store",
        signal,
      });
      await response.body?.cancel();
      if (REDIRECTS.has(response.status)) {
        const location = response.headers.get("location");
        if (!location || hop === MAX_REDIRECTS) return false;
        target = new URL(location, target).href;
        continue;
      }
      if (response.status !== 200 || response.headers.get("etag") !== asset.etag) return false;
      break;
    }
  }
  return true;
}
export { sdv };

/** Bounded fan-out that preserves input order and stops at the first failure. */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  map: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  let failed = false;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (!failed) {
        const index = next++;
        if (index >= items.length) return;
        try {
          results[index] = await map(items[index], index);
        } catch (error) {
          failed = true;
          throw error;
        }
      }
    }),
  );
  return results;
}
