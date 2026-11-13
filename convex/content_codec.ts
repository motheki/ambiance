import { inflateSync } from "fflate/browser";
import type { GenericValidator } from "convex/values";
import * as c from "./compact";
import {
  checksum,
  logicalJSON,
  nativeBytes,
  packStoredContent,
  MAX_DECODED_BYTES,
  MAX_PACKED_BYTES,
  type StoredContent,
} from "./content_encoding";
export {
  logicalJSON,
  nativeBytes,
  packStoredContent,
  packedContent,
  MAX_DECODED_BYTES,
  MAX_PACKED_BYTES,
  type StoredContent,
  type PackedContent,
} from "./content_encoding";
const decoder = new TextDecoder("utf-8", { fatal: true });

/** Native database bytes, NOT _storage. The transport remains c.object (logical).
 * Parent integration: schema footballContent.data = c.storedData; after validating
 * a logical object, insert storedContentObject(object) plus season/generation and
 * charge estimatedStoredContentBytes(object). packStoredContent is the always-packed
 * primitive; storedContentObject keeps small plain records when packing costs more.
 * Decode EVERY objectFor data consumer
 * (inventory, reference validation, activation, GC) with unpackStoredContent(data,
 * {key, hash}). Do not change persisted legacy estimatedBytes during deletion.
 * publicationWriteBytes must use estimatedStoredContentBytes for content only;
 * journals/control retain c.estimatedBytes. Dependency: fflate@0.8.2, production.
 */
export function storedContentObject(object: c.ContentObject) {
  const plainBytes = nativeBytes(object.data);
  let data: StoredContent = object.data;
  if (plainBytes <= 128) {
    // The packed envelope alone costs ~100 bytes. Avoid allocating a compressor
    // for tiny lists/postings: any forgone saving is at most 32 bytes per record.
    // Still validate logical values; this is not a bypass for non-JSON content.
    logicalJSON(object.data);
  } else {
    const packed = packStoredContent(object.data);
    if (nativeBytes(packed) < plainBytes) data = packed;
  }
  const stored = { ...object, data };
  if (nativeBytes(stored) + 512 > c.MAX_DOCUMENT_BYTES)
    throw new Error("NATIVE_DOCUMENT_TOO_LARGE");
  return stored;
}
export const estimatedStoredContentBytes = (object: c.ContentObject): number =>
  c.estimatedBytes(storedContentObject(object));

// Validate decompressed JSON against the SAME authored logical validator. Never
// maintain a second, drifting domain model; newly expanded historical rows work
// when c.data changes. Only the JSON types used by c.data are accepted.
function matches(value: unknown, validator: GenericValidator): boolean {
  switch (validator.kind) {
    case "null":
      return value === null;
    case "string":
      return typeof value === "string";
    case "float64":
      return typeof value === "number" && Number.isFinite(value);
    case "boolean":
      return typeof value === "boolean";
    case "literal":
      return value === validator.value;
    case "union":
      return validator.members.some((v: GenericValidator) => matches(value, v));
    case "array":
      return (
        Array.isArray(value) &&
        value.every((v) => matches(v, validator.element))
      );
    case "record":
      return (
        !!value &&
        typeof value === "object" &&
        !Array.isArray(value) &&
        Object.entries(value).every(
          ([key, item]) =>
            matches(key, validator.key) && matches(item, validator.value),
        )
      );
    case "object": {
      if (!value || typeof value !== "object" || Array.isArray(value))
        return false;
      const row = value as Record<string, unknown>;
      const fields: Record<string, GenericValidator> = validator.fields;
      return (
        Object.keys(row).every((key) => Object.hasOwn(fields, key)) &&
        Object.entries(fields).every(([key, field]) =>
          Object.hasOwn(row, key)
            ? matches(row[key], field)
            : field.isOptional === "optional",
        )
      );
    }
    default:
      return false;
  }
}

/** Supply the persisted row key/hash, not caller-controlled alternative identity.
 * Plain projection 2 remains readable; packed envelopes are projection 3 only.
 * No cache of mutable caller data, no automatic re-encoding/rewrite of old rows.
 */
export async function unpackStoredContent(
  stored: StoredContent,
  identity: { key: string; hash: string },
): Promise<c.Content> {
  if (identity.key.length > 256 || !/^[a-f0-9]{64}$/.test(identity.hash))
    throw new Error("INVALID_CONTENT_IDENTITY");
  if (
    nativeBytes({ key: identity.key, hash: identity.hash, data: stored }) +
      512 >
    c.MAX_DOCUMENT_BYTES
  )
    throw new Error("CONTENT_DECODE_LIMIT");
  let data: c.Content;
  if (stored.kind === "packed") {
    if (
      stored.codec !== "deflate-json-v1" ||
      stored.version !== 3 ||
      !Number.isSafeInteger(stored.decodedBytes) ||
      stored.decodedBytes < 1 ||
      stored.decodedBytes > MAX_DECODED_BYTES ||
      !(stored.payload instanceof ArrayBuffer) ||
      stored.payload.byteLength < 1 ||
      stored.payload.byteLength > MAX_PACKED_BYTES ||
      !Number.isSafeInteger(stored.checksum) ||
      stored.checksum < 0 ||
      stored.checksum > 0xffffffff
    )
      throw new Error("INVALID_PACKED_CONTENT");
    const payload = new Uint8Array(stored.payload);
    if (checksum(payload) !== stored.checksum)
      throw new Error("CONTENT_CHECKSUM_MISMATCH");
    try {
      // fflate's explicit output never grows. The extra byte detects overflow:
      // fixed-output inflate otherwise silently truncates at the declared size.
      // Input is also capped: work is bounded by <=59KB DEFLATE, even for bombs.
      const output = inflateSync(payload, {
        out: new Uint8Array(stored.decodedBytes + 1),
      });
      if (output.byteLength !== stored.decodedBytes) throw new Error("length");
      const text = decoder.decode(output);
      data = JSON.parse(text) as c.Content;
      // Bounds depth/nodes before recursive schema matching; also rejects duplicate
      // keys, alternate number spellings, noncanonical encodings and invalid UTF-8.
      if (logicalJSON(data) !== text || !matches(data, c.data))
        throw new Error("shape");
    } catch {
      throw new Error("CORRUPT_PACKED_CONTENT");
    }
    if (identity.hash !== (await c.contentHash(identity.key, data, 3)))
      throw new Error("CONTENT_HASH_MISMATCH");
  } else {
    data = stored;
    // Try v2 first: existing data was hashed with receipt canonicalization.
    if (
      identity.hash !== (await c.contentHash(identity.key, data, 2)) &&
      identity.hash !== (await c.contentHash(identity.key, data, 3))
    )
      throw new Error("CONTENT_HASH_MISMATCH");
  }
  return data;
}

export const decodedContentBytes = (data: StoredContent): number =>
  data.kind === "packed" ? data.decodedBytes : nativeBytes(data);
