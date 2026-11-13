// Runtime-independent format primitives. Keep this module free of runtime imports
// from compact/read/codec: validators must initialize in ANY import order.
import { deflateSync } from "fflate/browser";
import { v, type Infer } from "convex/values";
import type { Content } from "./compact";
export const MAX_LOGICAL_DOCUMENT_BYTES = 60_000;

export const packedContent = v.object({
  kind: v.literal("packed"),
  codec: v.literal("deflate-json-v1"),
  version: v.literal(3),
  decodedBytes: v.number(),
  checksum: v.number(),
  payload: v.bytes(),
});
export type PackedContent = Infer<typeof packedContent>;
export type StoredContent = Content | PackedContent;
export const MAX_DECODED_BYTES = 59_000;
export const MAX_PACKED_BYTES = 59_000;
const encoder = new TextEncoder();
function utf8Length(text: string): number {
  let size = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) size++;
    else if (code < 0x800) size += 2;
    else if (
      code >= 0xd800 &&
      code <= 0xdbff &&
      text.charCodeAt(i + 1) >= 0xdc00 &&
      text.charCodeAt(i + 1) <= 0xdfff
    ) {
      size += 4;
      i++;
    } else size += 3;
  }
  return size;
}

/** Canonical logical JSON: unlike receipt/fingerprint canonicalization, NEVER
 * removes timestamp-named fields. Reject non-JSON data rather than lose it.
 * -0 is emitted as -0 (JSON.parse preserves it); null, Unicode, order of arrays,
 * all identities and source fields are preserved. Sorting uses UTF-16 code units.
 * Bound traversal BEFORE serializing/allocating any large string or graph.
 */
export function logicalJSON(value: unknown): string {
  let nodes = 0,
    size = 0;
  function reserve(text: string) {
    // Counting scalar fragments must not allocate one Uint8Array per field.
    size += utf8Length(text);
    if (size > MAX_LOGICAL_DOCUMENT_BYTES + 1024)
      throw new Error("CONTENT_DECODE_LIMIT");
    return text;
  }
  function encode(value: unknown, depth: number): string {
    if (++nodes > 20_000 || depth > 32)
      throw new Error("CONTENT_STRUCTURE_LIMIT");
    if (value === null) return reserve("null");
    if (typeof value === "string") {
      if (value.length > MAX_LOGICAL_DOCUMENT_BYTES)
        throw new Error("CONTENT_DECODE_LIMIT");
      return reserve(JSON.stringify(value));
    }
    if (typeof value === "boolean") return reserve(String(value));
    if (typeof value === "number") {
      if (!Number.isFinite(value)) throw new Error("NONFINITE_CONTENT");
      return reserve(Object.is(value, -0) ? "-0" : String(value));
    }
    if (Array.isArray(value)) {
      if (value.length > 8192) throw new Error("CONTENT_STRUCTURE_LIMIT");
      reserve("[" + ",".repeat(Math.max(0, value.length - 1)) + "]");
      return `[${Array.from(value, (item) => encode(item, depth + 1)).join(",")}]`;
    }
    if (
      value &&
      typeof value === "object" &&
      Object.getPrototypeOf(value) === Object.prototype
    ) {
      const keys = Object.keys(value).sort();
      if (keys.length > 1024) throw new Error("CONTENT_STRUCTURE_LIMIT");
      reserve("{" + ",".repeat(Math.max(0, keys.length - 1)) + "}");
      return `{${keys
        .map((key) => {
          const descriptor = Object.getOwnPropertyDescriptor(value, key)!;
          if (!("value" in descriptor))
            throw new Error("UNSERIALIZABLE_CONTENT");
          if (key.length > MAX_LOGICAL_DOCUMENT_BYTES)
            throw new Error("CONTENT_DECODE_LIMIT");
          return (
            reserve(JSON.stringify(key) + ":") +
            encode(descriptor.value, depth + 1)
          );
        })
        .join(",")}}`;
    }
    throw new Error("UNSERIALIZABLE_CONTENT");
  }
  return encode(value, 0);
}

/** Binary-aware planning units, retaining the existing JSON envelope convention.
 * The bytes placeholder is removed, not counted as {} or base64 transport bytes.
 * This is not a claim about Convex's internal physical storage/billing format.
 */
export function nativeBytes(value: unknown): number {
  let binary = 0;
  const text = JSON.stringify(value, (_key, item) => {
    if (item instanceof ArrayBuffer) {
      binary += item.byteLength - 4; // replacing the four-byte null placeholder
      return null;
    }
    return item;
  });
  if (text === undefined) throw new Error("UNSERIALIZABLE_CONTENT");
  return utf8Length(text) + binary;
}

// CRC protects the exact encoded bytes, including trailing garbage ignored by
// DEFLATE. It is not authentication: the independent SHA-256 logical hash below
// binds the decoded content, key and projection version.
export function checksum(payload: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of payload) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function packStoredContent(data: Content): PackedContent {
  const input = encoder.encode(logicalJSON(data));
  if (input.byteLength > MAX_DECODED_BYTES)
    throw new Error("CONTENT_DECODE_LIMIT");
  // Keep the match table at 4K entries (8 KiB), not fflate's default much larger
  // table per document. Planning and write estimation both compress every record;
  // table churn otherwise pushes full retained-play refreshes past action RSS.
  const compressed = deflateSync(input, { level: 9, mem: 0 });
  if (compressed.byteLength > MAX_PACKED_BYTES)
    throw new Error("CONTENT_ENCODE_LIMIT");
  return {
    kind: "packed",
    codec: "deflate-json-v1",
    version: 3,
    decodedBytes: input.byteLength,
    checksum: checksum(compressed),
    payload: compressed.slice().buffer,
  };
}
