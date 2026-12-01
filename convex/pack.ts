/** Deflated JSON for documents that are only ever read whole and never
 * filtered or indexed by their contents: a box score, a win-probability chart.
 * Repeated keys make such documents compress to about a fifth of their size,
 * which is what a read, a write and storage are all measured in. The logical
 * value is validated where it enters (mutation arguments) and where it leaves
 * (query return validators); these bytes are only how it rests. */
import { deflateSync, inflateSync } from "fflate/browser";

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export function packJson(value: unknown): ArrayBuffer {
  const packed = deflateSync(encoder.encode(JSON.stringify(value)), {
    level: 6,
  });
  // A standalone buffer of exactly the packed length, not a view into a pool.
  return packed.slice().buffer as ArrayBuffer;
}

export function unpackJson<T>(packed: ArrayBuffer): T {
  return JSON.parse(decoder.decode(inflateSync(new Uint8Array(packed)))) as T;
}
