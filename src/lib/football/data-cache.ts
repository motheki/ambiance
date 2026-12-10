/** Reads kept in the data cache, which every request to the server shares. */
import { unstable_cache } from "next/cache";

/** Seconds a stored read is served before the next request refreshes it. */
export type CacheLife = { revalidate: number };
type Entry = { life: CacheLife; tags: string[] };

/**
 * `read` with its results stored under `name` and its arguments. `entry` gives
 * a call's lifetime and the tags whose revalidation drops it. Arguments and
 * results must be JSON values. A read that throws stores nothing.
 */
export function cached<A extends unknown[], R>(
  name: string,
  entry: (...args: NoInfer<A>) => Entry,
  read: (...args: A) => Promise<R>,
) {
  return (...args: A): Promise<R> => {
    const { life, tags } = entry(...args);
    return unstable_cache(read, [name], { revalidate: life.revalidate, tags })(...args);
  };
}

/**
 * As `cached`, for a read whose lifetime depends on what it returns: a result
 * that `settled` accepts is kept for `lives.settled`, any other for
 * `lives.open`. A lifetime is fixed before a read runs, so there is one entry
 * for each. The first also records that a result is not settled yet. `lives`
 * may depend on the call's arguments.
 */
type Lives = { settled: CacheLife; open: CacheLife };
export function cachedBySettled<A extends unknown[], R>(
  name: string,
  tags: (...args: NoInfer<A>) => string[],
  callLives: Lives | ((...args: NoInfer<A>) => Lives),
  settled: (result: NoInfer<R>) => boolean,
  read: (...args: A) => Promise<R>,
) {
  return async (...args: A): Promise<R> => {
    const lives = typeof callLives === "function" ? callLives(...args) : callLives;
    // Both entries miss on a first call. They share its one read.
    let reading: Promise<R> | undefined;
    const once = () => (reading ??= read(...args));
    const kept = await unstable_cache(
      async (..._key: A) => {
        const result = await once();
        return settled(result) ? { result } : null;
      },
      [name, "settled"],
      { revalidate: lives.settled.revalidate, tags: tags(...args) },
    )(...args);
    if (kept) return kept.result;
    return unstable_cache(async (..._key: A) => once(), [name], {
      revalidate: lives.open.revalidate,
      tags: tags(...args),
    })(...args);
  };
}
