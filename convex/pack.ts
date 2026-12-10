/** Deflated JSON for documents that are only ever read whole and never
 * filtered or indexed by their contents: a box score, a win-probability chart.
 * Repeated keys make such documents compress to about a fifth of their size,
 * which is what a read, a write and storage are all measured in. The logical
 * value is validated where it enters (mutation arguments) and where it leaves
 * (query return validators); these bytes are only how it rests. */
import { deflateSync, inflateSync } from "fflate/browser";

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

/** Pack JSON text the caller already holds (it may have digested it first). */
export function packText(json: string): ArrayBuffer {
  const packed = deflateSync(encoder.encode(json), {
    level: 6,
  });
  // A standalone buffer of exactly the packed length, not a view into a pool.
  return packed.slice().buffer as ArrayBuffer;
}

export const packJson = (value: unknown): ArrayBuffer => packText(JSON.stringify(value));

export function unpackJson<T>(packed: ArrayBuffer): T {
  return JSON.parse(decoder.decode(inflateSync(new Uint8Array(packed)))) as T;
}
