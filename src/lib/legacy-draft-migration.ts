import { createHash } from "node:crypto";
import { inflateSync, unzipSync, type UnzipFileInfo } from "fflate";

/** Admin-only archive logic. Never import from an application route or component.
 * All source documents, including hashes and original state.boardId, stay verbatim.
 * Archive board IDs are explicit mappings, NOT IDs of the live board_snapshots table.
 * No live tables are created, updated, published, or deleted by this migration.
 */
export const LEGACY_TABLES = [
  "boardSnapshots",
  "boardPlayers",
  "boardHeads",
  "drafts",
] as const;
export type LegacyTable = (typeof LEGACY_TABLES)[number];
export type Source = {
  classification: "local-anonymous" | "local" | "dev" | "preview" | "prod";
  deployment: string;
};
export interface ArchiveClient {
  query(
    sql: string,
    values?: unknown[],
  ): Promise<{ rows: Record<string, unknown>[] }>;
}
export class MigrationError extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}
function requireCondition(condition: unknown, code: string): asserts condition {
  if (!condition) throw new MigrationError(code);
}
export const LEGACY_ZIP_LIMITS = {
  compressedBytes: 512 * 1024 * 1024,
  uncompressedBytes: 512 * 1024 * 1024,
  entryBytes: 256 * 1024 * 1024,
} as const;
const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++)
    value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value >>> 0;
});
function crc32(bytes: Uint8Array): number {
  let value = 0xffffffff;
  for (const byte of bytes)
    value = (value >>> 8) ^ crcTable[(value ^ byte) & 255];
  return (value ^ 0xffffffff) >>> 0;
}

/** Strict, in-memory reader for classic and bounded ZIP64 Convex exports.
 * Preflight every originalSize before allocating output. fflate's fixed-size
 * inflate output gets one sentinel byte so dishonest small sizes cannot silently
 * truncate data. Unsafe ZIP64 sizes, encryption, multi-disk, unknown paths, overlapping entries,
 * invalid UTF-8/JSON, bad CRCs and inconsistent local/central headers fail closed.
 * Limits can only be lowered (also lets tests exercise bounds with tiny fixtures).
 */
export function readLegacyZip(
  bytes: Uint8Array,
  lowerLimits: Partial<Record<keyof typeof LEGACY_ZIP_LIMITS, number>> = {},
): Record<LegacyTable, string> {
  try {
    const check = (condition: unknown) =>
      requireCondition(condition, "ZIP_READ_FAILED");
    const limits = { ...LEGACY_ZIP_LIMITS, ...lowerLimits };
    for (const key of Object.keys(
      LEGACY_ZIP_LIMITS,
    ) as (keyof typeof limits)[]) {
      check(
        Number.isSafeInteger(limits[key]) &&
          limits[key] > 0 &&
          limits[key] <= LEGACY_ZIP_LIMITS[key],
      );
    }
    check(bytes.length >= 22 && bytes.length <= limits.compressedBytes);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u16 = (at: number) => view.getUint16(at, true);
    const u32 = (at: number) => view.getUint32(at, true);
    const u64 = (at: number) => {
      const value = Number(view.getBigUint64(at, true));
      check(Number.isSafeInteger(value));
      return value;
    };
    const decode = (data: Uint8Array) =>
      new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data);
    let end = bytes.length - 22;
    while (end >= Math.max(0, bytes.length - 65557) && u32(end) !== 0x06054b50)
      end--;
    check(
      end >= 0 &&
        u32(end) === 0x06054b50 &&
        end + 22 + u16(end + 20) === bytes.length,
    );
    check(
      u16(end + 4) === 0 &&
        u16(end + 6) === 0 &&
        u16(end + 8) === u16(end + 10),
    );
    const allowed = new Set([
      "README.md",
      "_tables/documents.jsonl",
      ...LEGACY_TABLES.flatMap((table) => [
        `${table}/documents.jsonl`,
        `${table}/generated_schema.jsonl`,
      ]),
    ]);
    let count = u16(end + 10),
      centralStart = u32(end + 16),
      centralSize = u32(end + 12),
      centralEnd = end;
    if (end >= 20 && u32(end - 20) === 0x07064b50) {
      const zip64 = u64(end - 12);
      check(
        u32(end - 16) === 0 &&
          u32(end - 4) === 1 &&
          zip64 + 56 <= end - 20 &&
          u32(zip64) === 0x06064b50 &&
          u64(zip64 + 4) >= 44 &&
          zip64 + 12 + u64(zip64 + 4) === end - 20 &&
          u32(zip64 + 16) === 0 &&
          u32(zip64 + 20) === 0 &&
          u64(zip64 + 24) === u64(zip64 + 32),
      );
      const zip64Count = u64(zip64 + 32),
        zip64Size = u64(zip64 + 40),
        zip64Start = u64(zip64 + 48);
      check(
        (count === 0xffff || count === zip64Count) &&
          (centralSize === 0xffffffff || centralSize === zip64Size) &&
          (centralStart === 0xffffffff || centralStart === zip64Start),
      );
      count = zip64Count;
      centralSize = zip64Size;
      centralStart = zip64Start;
      centralEnd = zip64;
    }
    check(
      count > 0 &&
        count <= allowed.size &&
        centralStart + centralSize === centralEnd,
    );
    const metadata = new Map<string, UnzipFileInfo>();
    let compressed = 0,
      uncompressed = 0;
    // Metadata-only pass: never decompress during filter inspection, including
    // skipped README/schema entries, and never allow a duplicate to be overwritten.
    unzipSync(bytes, {
      filter(info) {
        check(allowed.has(info.name) && !metadata.has(info.name));
        check(
          (info.compression === 0 || info.compression === 8) &&
            Number.isSafeInteger(info.size) &&
            info.size >= 0 &&
            Number.isSafeInteger(info.originalSize) &&
            info.originalSize >= 0 &&
            info.originalSize <= limits.entryBytes,
        );
        compressed += info.size;
        uncompressed += info.originalSize;
        check(
          compressed <= limits.compressedBytes &&
            uncompressed <= limits.uncompressedBytes,
        );
        metadata.set(info.name, info);
        return false;
      },
    });
    check(metadata.size === count && metadata.has("_tables/documents.jsonl"));
    const entries: {
      name: string;
      start: number;
      dataStart: number;
      dataEnd: number;
      end: number;
      crc: number;
      info: UnzipFileInfo;
    }[] = [];
    const readExtras = (start: number, length: number) => {
      const stop = start + length;
      const fields = new Map<number, { start: number; end: number }>();
      while (start < stop) {
        check(start + 4 <= stop);
        const id = u16(start),
          fieldEnd = start + 4 + u16(start + 2);
        check(fieldEnd <= stop && !fields.has(id));
        fields.set(id, { start: start + 4, end: fieldEnd });
        start = fieldEnd;
      }
      return fields;
    };
    const zip64Values = (
      fields: ReturnType<typeof readExtras>,
      values: number[],
    ) => {
      const field = fields.get(1);
      let at = field?.start ?? 0;
      return values.map((value) => {
        if (value !== 0xffffffff) return value;
        check(field && at + 8 <= field.end);
        const resolved = u64(at);
        at += 8;
        return resolved;
      });
    };
    let offset = centralStart;
    for (let i = 0; i < count; i++) {
      check(offset + 46 <= centralEnd && u32(offset) === 0x02014b50);
      const flags = u16(offset + 8),
        nameSize = u16(offset + 28),
        extraSize = u16(offset + 30);
      const next = offset + 46 + nameSize + extraSize + u16(offset + 32);
      check(
        next <= centralEnd && (flags & ~0x080e) === 0 && u16(offset + 34) === 0,
      );
      const name = decode(bytes.subarray(offset + 46, offset + 46 + nameSize));
      const info = metadata.get(name);
      const extras = readExtras(offset + 46 + nameSize, extraSize);
      const [originalSize, size, start] = zip64Values(extras, [
        u32(offset + 24),
        u32(offset + 20),
        u32(offset + 42),
      ]);
      check(info && info.size === size && info.originalSize === originalSize);
      if (!info) throw new MigrationError("ZIP_READ_FAILED");
      // Reject Unix symlinks/special files, not just traversal-shaped names.
      const fileType = (u32(offset + 38) >>> 16) & 0xf000;
      check(fileType === 0 || fileType === 0x8000);
      const crc = u32(offset + 16);
      check(
        start + 30 <= centralStart &&
          u32(start) === 0x04034b50 &&
          u16(start + 6) === flags &&
          u16(start + 8) === info.compression,
      );
      const localNameSize = u16(start + 26),
        localExtraSize = u16(start + 28);
      const dataStart = start + 30 + localNameSize + localExtraSize,
        dataEnd = dataStart + info.size;
      check(
        dataEnd <= centralStart &&
          decode(bytes.subarray(start + 30, start + 30 + localNameSize)) ===
            name,
      );
      const localExtras = readExtras(
        start + 30 + localNameSize,
        localExtraSize,
      );
      const [localOriginalSize, localSize] = zip64Values(localExtras, [
        u32(start + 22),
        u32(start + 18),
      ]);
      let entryEnd = dataEnd;
      if (flags & 8) {
        check(
          (u32(start + 14) === 0 || u32(start + 14) === crc) &&
            (localSize === 0 || localSize === size) &&
            (localOriginalSize === 0 || localOriginalSize === originalSize),
        );
        const wide =
          u32(offset + 20) === 0xffffffff ||
          u32(offset + 24) === 0xffffffff ||
          u32(start + 18) === 0xffffffff ||
          u32(start + 22) === 0xffffffff;
        if (u32(entryEnd) === 0x08074b50) entryEnd += 4;
        // Convex exports use 32-bit sentinel descriptors with actual sizes in
        // ZIP64 central extras. Accept only the paired sentinel convention;
        // inflated length and CRC are still independently checked below.
        const sentinels =
          wide &&
          extras.has(1) &&
          localExtras.has(1) &&
          u32(entryEnd + 4) === 0xffffffff &&
          u32(entryEnd + 8) === 0xffffffff;
        const descriptorBytes = wide && !sentinels ? 20 : 12;
        check(
          entryEnd + descriptorBytes <= centralStart &&
            u32(entryEnd) === crc &&
            (sentinels ||
              ((wide ? u64(entryEnd + 4) : u32(entryEnd + 4)) === size &&
                (wide ? u64(entryEnd + 12) : u32(entryEnd + 8)) ===
                  originalSize)),
        );
        entryEnd += descriptorBytes;
      } else
        check(
          u32(start + 14) === crc &&
            localSize === size &&
            localOriginalSize === originalSize,
        );
      entries.push({
        name,
        start,
        dataStart,
        dataEnd,
        end: entryEnd,
        crc,
        info,
      });
      offset = next;
    }
    check(offset === centralEnd);
    let localEnd = 0;
    for (const entry of [...entries].sort((a, b) => a.start - b.start)) {
      check(entry.start === localEnd);
      localEnd = entry.end;
    }
    check(localEnd === centralStart);
    const text = new Map<string, string>();
    for (const entry of entries) {
      const input = bytes.subarray(entry.dataStart, entry.dataEnd);
      const output =
        entry.info.compression === 0
          ? input
          : inflateSync(input, {
              out: new Uint8Array(entry.info.originalSize + 1),
            });
      check(
        output.length === entry.info.originalSize &&
          crc32(output) === entry.crc,
      );
      const raw = decode(output);
      if (entry.name.endsWith(".jsonl")) {
        for (const line of raw.split("\n")) {
          if (!line.trim()) continue;
          const value: unknown = JSON.parse(line);
          // Convex generated schema sidecars contain JSON strings, not records.
          if (entry.name.endsWith("/documents.jsonl")) object(value);
        }
      }
      text.set(entry.name, raw);
    }
    const catalog = new Set<string>();
    const tableIds = new Set<number>();
    for (const line of text.get("_tables/documents.jsonl")!.split("\n")) {
      if (!line.trim()) continue;
      const row = object(JSON.parse(line));
      check(
        LEGACY_TABLES.includes(row.name as LegacyTable) &&
          !catalog.has(String(row.name)) &&
          Number.isSafeInteger(row.id) &&
          !tableIds.has(Number(row.id)),
      );
      catalog.add(String(row.name));
      tableIds.add(Number(row.id));
    }
    const tables = {} as Record<LegacyTable, string>;
    for (const table of LEGACY_TABLES) {
      check(catalog.has(table) === text.has(`${table}/documents.jsonl`));
      check(!text.has(`${table}/generated_schema.jsonl`) || catalog.has(table));
      tables[table] = text.get(`${table}/documents.jsonl`) ?? "";
    }
    return tables;
  } catch {
    // ZIP/decoder errors can include file names or payloads; never relay them.
    throw new MigrationError("ZIP_READ_FAILED");
  }
}

export function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}
export function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  return `{${Object.keys(value)
    .sort()
    .map(
      (key) =>
        `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`,
    )
    .join(",")}}`;
}
function object(value: unknown): Record<string, unknown> {
  requireCondition(
    value && typeof value === "object" && !Array.isArray(value),
    "INVALID_DOCUMENT",
  );
  return value as Record<string, unknown>;
}
export type ArchiveDocument = {
  table: LegacyTable;
  id: string;
  hash: string;
  raw: string;
  value: Record<string, unknown>;
};
export type BoardMapping = {
  sourceId: string;
  hash: string;
  archiveId: string;
  json: string;
};
export type ArchivePlan = {
  source: Source;
  sourceKey: string;
  exportHash: string;
  checksum: string;
  documents: ArchiveDocument[];
  boards: BoardMapping[];
  counts: Record<LegacyTable, number>;
};
/** Input is the exact documents.jsonl text from a consistent Convex snapshot ZIP. */
export function planArchive(
  source: Source,
  exportHash: string,
  tables: Record<LegacyTable, string>,
): ArchivePlan {
  requireCondition(
    ["local-anonymous", "local", "dev", "preview", "prod"].includes(
      source.classification,
    ) &&
      /^[A-Za-z0-9_-]+$/.test(source.deployment) &&
      /^[a-f0-9]{64}$/.test(exportHash),
    "INVALID_SOURCE",
  );
  const sourceKey = sha256(canonical(source));
  const documents: ArchiveDocument[] = [];
  const counts = Object.fromEntries(
    LEGACY_TABLES.map((table) => [table, 0]),
  ) as Record<LegacyTable, number>;
  for (const table of LEGACY_TABLES) {
    requireCondition(typeof tables[table] === "string", "MISSING_TABLE");
    const ids = new Set<string>();
    for (const raw of tables[table].split("\n")) {
      if (!raw.trim()) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new MigrationError("INVALID_JSON");
      }
      const value = object(parsed);
      requireCondition(
        typeof value._id === "string" &&
          value._id.length > 0 &&
          typeof value._creationTime === "number" &&
          Number.isFinite(value._creationTime),
        "INVALID_DOCUMENT",
      );
      requireCondition(!ids.has(value._id), "DUPLICATE_SOURCE_ID");
      ids.add(value._id);
      documents.push({ table, id: value._id, hash: sha256(raw), raw, value });
      counts[table]++;
    }
  }
  documents.sort(
    (a, b) => a.table.localeCompare(b.table) || a.id.localeCompare(b.id),
  );
  const snapshots = new Map(
    documents.filter((d) => d.table === "boardSnapshots").map((d) => [d.id, d]),
  );
  const players = new Map<string, ArchiveDocument[]>();
  for (const doc of documents) {
    if (doc.table === "boardSnapshots") continue;
    const snapshotId = doc.value.snapshotId;
    requireCondition(
      typeof snapshotId === "string" && snapshots.has(snapshotId),
      "ORPHAN_SNAPSHOT_REFERENCE",
    );
    if (doc.table === "boardPlayers") {
      requireCondition(
        Number.isSafeInteger(doc.value.ordinal) &&
          Number(doc.value.ordinal) >= 0 &&
          typeof doc.value.playerId === "string",
        "INVALID_PLAYER",
      );
      const player = object(doc.value.player);
      requireCondition(player.id === doc.value.playerId, "INVALID_PLAYER");
      const list = players.get(snapshotId) ?? [];
      list.push(doc);
      players.set(snapshotId, list);
    }
    if (doc.table === "drafts") {
      requireCondition(
        typeof doc.value.secretHash === "string" &&
          /^[a-f0-9]{64}$/.test(doc.value.secretHash) &&
          Number.isSafeInteger(doc.value.revision) &&
          Number(doc.value.revision) > 0,
        "INVALID_DRAFT",
      );
      // Do not revalidate with today's board/rules or rewrite historical state.
      object(doc.value.state);
    }
  }
  const boards = [...snapshots.values()].map((snapshot): BoardMapping => {
    const rows = (players.get(snapshot.id) ?? []).sort(
      (a, b) => Number(a.value.ordinal) - Number(b.value.ordinal),
    );
    requireCondition(
      new Set(rows.map((r) => r.value.ordinal)).size === rows.length &&
        new Set(rows.map((r) => r.value.playerId)).size === rows.length,
      "DUPLICATE_PLAYER",
    );
    requireCondition(
      snapshot.value.status === "ready" || snapshot.value.status === "staging",
      "INVALID_SNAPSHOT",
    );
    object(snapshot.value.metadata);
    if (snapshot.value.status === "ready") {
      requireCondition(
        snapshot.value.playerCount === rows.length &&
          snapshot.value.importedCount === rows.length &&
          rows.every((r, i) => r.value.ordinal === i),
        "INCOMPLETE_READY_SNAPSHOT",
      );
    }
    // This envelope preserves snapshot status/counters and ordered full player rows.
    const json = canonical({
      snapshot: snapshot.value,
      players: rows.map((r) => r.value),
    });
    const hash = sha256(json);
    return {
      sourceId: snapshot.id,
      hash,
      archiveId: `convex-archive:${sourceKey}:${sha256(snapshot.id)}:${hash}`,
      json,
    };
  });
  const checksum = sha256(
    canonical(documents.map((d) => [d.table, d.id, d.hash])),
  );
  return { source, sourceKey, exportHash, checksum, documents, boards, counts };
}

const prefix = '"my_db"."ambiance".';
export const ARCHIVE_TABLES = {
  documents: `${prefix}"legacy_convex_documents"`,
  boards: `${prefix}"legacy_convex_board_map"`,
  members: `${prefix}"legacy_convex_export_rows"`,
  exports: `${prefix}"legacy_convex_exports"`,
};
const ddl = [
  `CREATE TABLE IF NOT EXISTS ${ARCHIVE_TABLES.documents} (source_key VARCHAR NOT NULL, source_table VARCHAR NOT NULL, source_id VARCHAR NOT NULL, content_sha256 VARCHAR NOT NULL, document_json VARCHAR NOT NULL, PRIMARY KEY (source_key, source_table, source_id, content_sha256))`,
  `CREATE TABLE IF NOT EXISTS ${ARCHIVE_TABLES.boards} (source_key VARCHAR NOT NULL, source_snapshot_id VARCHAR NOT NULL, board_sha256 VARCHAR NOT NULL, archive_board_id VARCHAR NOT NULL, board_json VARCHAR NOT NULL, PRIMARY KEY (source_key, source_snapshot_id, board_sha256))`,
  `CREATE TABLE IF NOT EXISTS ${ARCHIVE_TABLES.members} (source_key VARCHAR NOT NULL, export_sha256 VARCHAR NOT NULL, source_table VARCHAR NOT NULL, source_id VARCHAR NOT NULL, content_sha256 VARCHAR NOT NULL, archive_board_id VARCHAR, PRIMARY KEY (source_key, export_sha256, source_table, source_id))`,
  `CREATE TABLE IF NOT EXISTS ${ARCHIVE_TABLES.exports} (source_key VARCHAR NOT NULL, export_sha256 VARCHAR NOT NULL, source_json VARCHAR NOT NULL, counts_json VARCHAR NOT NULL, checksum VARCHAR NOT NULL, PRIMARY KEY (source_key, export_sha256))`,
];
async function liveState(client: ArchiveClient) {
  const tables: Record<string, { count: number; checksum: string }> = {};
  const hashes = new Set<string>();
  for (const table of ["board_snapshots", "board_head", "drafts"]) {
    const { rows } = await client.query(`SELECT * FROM ${prefix}"${table}"`);
    const encoded = rows.map(canonical).sort();
    tables[table] = {
      count: rows.length,
      checksum: sha256(canonical(encoded)),
    };
    if (table === "drafts")
      for (const row of rows) hashes.add(String(row.secret_hash));
  }
  return { tables, hashes };
}
export type MigrationReport = {
  counts: Record<LegacyTable, number>;
  checksum: string;
  boardMappings: number;
  insertedDocuments: number;
  retainedDocuments: number;
  liveDraftHashCollisions: number;
  liveTables: Record<string, { count: number; checksum: string }>;
};
/** Append-only, one transaction per consistent source snapshot. Retry explicitly on failure.
 * A failed COMMIT can be ambiguous; rerunning the same verified export reconciles it.
 * No raw SQL/driver error or bound value may escape the CLI's generic error handler.
 */
export async function applyArchive(
  client: ArchiveClient,
  plan: ArchivePlan,
): Promise<MigrationReport> {
  let begun = false;
  try {
    await client.query("BEGIN TRANSACTION");
    begun = true;
    const target = (
      await client.query("SELECT current_database() AS database_name")
    ).rows[0];
    requireCondition(target?.database_name === "my_db", "TARGET_MISMATCH");
    const before = await liveState(client);
    for (const sql of ddl) await client.query(sql);
    const boardIds = new Map(plan.boards.map((b) => [b.sourceId, b.archiveId]));
    let insertedDocuments = 0;
    for (const doc of plan.documents) {
      const inserted = await client.query(
        `INSERT INTO ${ARCHIVE_TABLES.documents} VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING RETURNING source_id`,
        [plan.sourceKey, doc.table, doc.id, doc.hash, doc.raw],
      );
      insertedDocuments += inserted.rows.length;
      const boardId = boardIds.get(
        doc.table === "boardSnapshots" ? doc.id : String(doc.value.snapshotId),
      );
      await client.query(
        `INSERT INTO ${ARCHIVE_TABLES.members} VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
        [
          plan.sourceKey,
          plan.exportHash,
          doc.table,
          doc.id,
          doc.hash,
          boardId ?? null,
        ],
      );
    }
    for (const board of plan.boards) {
      await client.query(
        `INSERT INTO ${ARCHIVE_TABLES.boards} VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
        [
          plan.sourceKey,
          board.sourceId,
          board.hash,
          board.archiveId,
          board.json,
        ],
      );
    }
    await client.query(
      `INSERT INTO ${ARCHIVE_TABLES.exports} VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
      [
        plan.sourceKey,
        plan.exportHash,
        canonical(plan.source),
        canonical(plan.counts),
        plan.checksum,
      ],
    );
    await verifyArchive(client, plan);
    const after = await liveState(client);
    requireCondition(
      canonical(before.tables) === canonical(after.tables),
      "LIVE_TABLES_CHANGED",
    );
    await client.query("COMMIT");
    begun = false;
    return {
      counts: plan.counts,
      checksum: plan.checksum,
      boardMappings: plan.boards.length,
      insertedDocuments,
      retainedDocuments: plan.documents.length - insertedDocuments,
      liveDraftHashCollisions: plan.documents.filter(
        (d) =>
          d.table === "drafts" && before.hashes.has(String(d.value.secretHash)),
      ).length,
      liveTables: after.tables,
    };
  } catch (error) {
    if (begun) await client.query("ROLLBACK").catch(() => {});
    if (error instanceof MigrationError) throw error;
    throw new MigrationError("ARCHIVE_DATABASE_FAILURE");
  }
}
/** Reconcile actual raw bytes, IDs, counts, mappings and manifest, not stored hashes alone. */
export async function verifyArchive(
  client: ArchiveClient,
  plan: ArchivePlan,
): Promise<void> {
  const { rows } = await client.query(
    `SELECT m.source_table, m.source_id, m.content_sha256, m.archive_board_id, d.document_json FROM ${ARCHIVE_TABLES.members} m LEFT JOIN ${ARCHIVE_TABLES.documents} d ON d.source_key = m.source_key AND d.source_table = m.source_table AND d.source_id = m.source_id AND d.content_sha256 = m.content_sha256 WHERE m.source_key = $1 AND m.export_sha256 = $2`,
    [plan.sourceKey, plan.exportHash],
  );
  requireCondition(
    rows.length === plan.documents.length,
    "ARCHIVE_COUNT_MISMATCH",
  );
  const byId = new Map(
    rows.map((r) => [canonical([r.source_table, r.source_id]), r]),
  );
  const boards = new Map(plan.boards.map((b) => [b.sourceId, b]));
  const reconciled: unknown[] = [];
  for (const doc of plan.documents) {
    const row = byId.get(canonical([doc.table, doc.id]));
    const board = boards.get(
      doc.table === "boardSnapshots" ? doc.id : String(doc.value.snapshotId),
    );
    requireCondition(
      row &&
        row.document_json === doc.raw &&
        row.content_sha256 === sha256(String(row.document_json)) &&
        row.content_sha256 === doc.hash &&
        row.archive_board_id === (board?.archiveId ?? null),
      "ARCHIVE_CHECKSUM_MISMATCH",
    );
    reconciled.push([row.source_table, row.source_id, row.content_sha256]);
  }
  requireCondition(
    sha256(canonical(reconciled)) === plan.checksum,
    "ARCHIVE_CHECKSUM_MISMATCH",
  );
  for (const board of plan.boards) {
    const result = await client.query(
      `SELECT archive_board_id, board_json FROM ${ARCHIVE_TABLES.boards} WHERE source_key = $1 AND source_snapshot_id = $2 AND board_sha256 = $3`,
      [plan.sourceKey, board.sourceId, board.hash],
    );
    requireCondition(
      result.rows.length === 1 &&
        result.rows[0].archive_board_id === board.archiveId &&
        result.rows[0].board_json === board.json,
      "BOARD_MAPPING_MISMATCH",
    );
  }
  const manifest = (
    await client.query(
      `SELECT source_json, counts_json, checksum FROM ${ARCHIVE_TABLES.exports} WHERE source_key = $1 AND export_sha256 = $2`,
      [plan.sourceKey, plan.exportHash],
    )
  ).rows;
  requireCondition(
    manifest.length === 1 &&
      manifest[0].source_json === canonical(plan.source) &&
      manifest[0].counts_json === canonical(plan.counts) &&
      manifest[0].checksum === plan.checksum,
    "MANIFEST_MISMATCH",
  );
}
