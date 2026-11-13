// Versioned, deterministic membership hints for projection-3 manifests. A negative
// is definitive; a positive still needs the ordinary indexed lookup. Freeze these
// parameters/hash/encoding under b1: changing any of them needs a new format tag.
export const PLAYER_BLOOM_BITS = 32_768;
export const PLAYER_BLOOM_HASHES = 4;
const PREFIX = "b1:";
const ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const CELLS = Math.ceil(PLAYER_BLOOM_BITS / 6);

function mix(value: number): number {
  value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
  return (value ^ (value >>> 16)) >>> 0;
}

// Two seeded FNV-1a hashes over exact UTF-16 code units, then avalanche and double
// hashing. No locale/normalization, crypto, async work, or platform string encoder.
function hashes(id: string): [number, number] {
  let a = 0x811c9dc5,
    b = 0x9e3779b9;
  for (let i = 0; i < id.length; i++) {
    const code = id.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x01000193);
  }
  return [mix(a), mix(b) | 1];
}

/** 4 KiB of bits as 5,462 six-bit ASCII cells plus a format tag. Packing six bits
 * per cell avoids Buffer/btoa dependencies and JSON escaping. The last cell has
 * only two meaningful bits. Order and duplicate IDs cannot change the output.
 */
export function createPlayerBloom(ids: Iterable<string>): string {
  const cells = new Uint8Array(CELLS);
  for (const id of ids) {
    const [a, b] = hashes(id);
    for (let i = 0; i < PLAYER_BLOOM_HASHES; i++) {
      const bit = (a + Math.imul(i, b)) & (PLAYER_BLOOM_BITS - 1);
      cells[Math.floor(bit / 6)] |= 1 << (bit % 6);
    }
  }
  let encoded = PREFIX;
  for (const cell of cells) encoded += ALPHABET[cell];
  return encoded;
}

/** Validate the ENTIRE bounded filter before allowing any negative. Unknown
 * versions, truncation, illegal characters or nonzero padding are errors, never
 * "absent". The enclosing content hash binds the exact filter bytes;
 * this hint must only be used after normal manifest integrity verification.
 */
export function parsePlayerBloom(encoded: string): (id: string) => boolean {
  if (
    typeof encoded !== "string" ||
    encoded.length !== PREFIX.length + CELLS ||
    !encoded.startsWith(PREFIX)
  )
    throw new Error("INVALID_PLAYER_BLOOM");
  const cells = new Uint8Array(CELLS);
  for (let i = 0; i < CELLS; i++) {
    const cell = ALPHABET.indexOf(encoded[i + PREFIX.length]);
    if (cell < 0 || (i === CELLS - 1 && cell >= 1 << (PLAYER_BLOOM_BITS % 6)))
      throw new Error("INVALID_PLAYER_BLOOM");
    cells[i] = cell;
  }
  return (id: string) => {
    const [a, b] = hashes(id);
    for (let i = 0; i < PLAYER_BLOOM_HASHES; i++) {
      const bit = (a + Math.imul(i, b)) & (PLAYER_BLOOM_BITS - 1);
      if (!(cells[Math.floor(bit / 6)] & (1 << (bit % 6)))) return false;
    }
    return true;
  };
}
