"use node";
import { AsyncLocalStorage } from "node:async_hooks";
import sdv, { configure } from "sportsdataverse";

/** The single acquisition library. Every upstream byte (ESPN and release assets)
 * is requested by sportsdataverse; this module only supplies its transport, so
 * the action's injected fetch, abort signal, host allow-list and size cap apply
 * to the library's own requests. Offline tests inject a fetch; nothing here
 * reads credentials, and no request carries any. */
type Scope = { fetcher: typeof fetch; signal?: AbortSignal };
const scope = new AsyncLocalStorage<Scope>();

const HOSTS = new Set([
  "site.api.espn.com",
  "sports.core.api.espn.com",
  "site.web.api.espn.com",
  "cdn.espn.com",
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
async function body(response: Response): Promise<ArrayBuffer> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > RESPONSE_BYTES) {
    await response.body?.cancel();
    throw new Error("SOURCE_TOO_LARGE");
  }
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > RESPONSE_BYTES) throw new Error("SOURCE_TOO_LARGE");
  return bytes;
}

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
  allowed(url.href);
  const timeout = AbortSignal.timeout(request.timeoutMs ?? 30_000);
  const response = await current.fetcher(url.href, {
    method: "GET",
    headers: request.headers,
    redirect: "follow",
    credentials: "omit",
    cache: "no-store",
    signal: current.signal ? AbortSignal.any([current.signal, timeout]) : timeout,
  });
  // Release downloads redirect to GitHub's asset CDN; nothing else may.
  if (response.url) allowed(response.url);
  const headers: Record<string, string> = {};
  response.headers.forEach((value, key) => (headers[key.toLowerCase()] = value));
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
) {
  return scope.run({ fetcher, signal }, run);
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
