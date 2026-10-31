import { describe, expect, it, vi } from "vitest";
import { zipSync, strToU8, Zip, ZipPassThrough } from "fflate";
import {
  applyArchive,
  ARCHIVE_TABLES,
  canonical,
  LEGACY_TABLES,
  planArchive,
  readLegacyZip,
  sha256,
  verifyArchive,
  type ArchiveClient,
  type LegacyTable,
  type Source,
} from "../src/lib/legacy-draft-migration";
import {
  confirmApply,
  confirmationDigest,
  main,
  readPrivate,
} from "../scripts/migrate-convex-drafts";

const source: Source = {
  classification: "local-anonymous",
  deployment: "synthetic-local",
};
const exportHash = sha256("synthetic snapshot ZIP");
function fixture() {
  const snapshot = {
    _id: "old-board",
    _creationTime: 1.25,
    metadata: { season: 2025 },
    status: "ready",
    playerCount: 1,
    importedCount: 1,
    importedBytes: 42,
  };
  const player = {
    _id: "player-row",
    _creationTime: 2.5,
    snapshotId: "old-board",
    ordinal: 0,
    playerId: "p1",
    player: { id: "p1", name: "Synthetic" },
  };
  const draft = {
    _id: "draft-row",
    _creationTime: 3.75,
    snapshotId: "old-board",
    secretHash: "a".repeat(64),
    revision: 7,
    state: {
      version: 1,
      boardId: "old-board",
      picks: [{ id: "p1", owner: "mine" }],
    },
  };
  const tables: Record<LegacyTable, string> = {
    boardSnapshots: JSON.stringify(snapshot),
    boardPlayers: JSON.stringify(player),
    boardHeads: JSON.stringify({
      _id: "head",
      _creationTime: 4,
      key: "current",
      snapshotId: "old-board",
    }),
    drafts: JSON.stringify(draft),
  };
  return { tables, snapshot, player, draft };
}
const plan = () => planArchive(source, exportHash, fixture().tables);

/** A transactional SQL contract fake; live PG/DuckDB syntax is checked by the admin run. */
class MemoryArchive implements ArchiveClient {
  documents: Record<string, unknown>[] = [];
  boards: Record<string, unknown>[] = [];
  members: Record<string, unknown>[] = [];
  exports: Record<string, unknown>[] = [];
  live = {
    board_snapshots: [
      { snapshot_id: "live-board", board_json: '{"unchanged":true}' },
    ],
    board_head: [{ singleton: 1, snapshot_id: "live-board", write_epoch: 9 }],
    drafts: [
      {
        secret_hash: "a".repeat(64),
        snapshot_id: "live-board",
        state_json: '{"doNotReplace":true}',
        revision: 21,
      },
    ],
  };
  calls: string[] = [];
  failInsert = false;
  corruptRead = false;
  database = "my_db";
  private backup?: Record<
    "documents" | "boards" | "members" | "exports",
    Record<string, unknown>[]
  >;
  async query(sql: string, values: unknown[] = []) {
    this.calls.push(sql);
    if (sql === "BEGIN TRANSACTION")
      this.backup = structuredClone({
        documents: this.documents,
        boards: this.boards,
        members: this.members,
        exports: this.exports,
      });
    if (sql === "ROLLBACK" && this.backup) Object.assign(this, this.backup);
    if (sql === "COMMIT") this.backup = undefined;
    if (
      ["BEGIN TRANSACTION", "ROLLBACK", "COMMIT"].includes(sql) ||
      sql.startsWith("CREATE TABLE")
    )
      return { rows: [] };
    if (sql === "SELECT current_database() AS database_name")
      return { rows: [{ database_name: this.database }] };
    for (const table of Object.keys(this.live) as (keyof typeof this.live)[]) {
      if (sql === `SELECT * FROM "my_db"."ambiance"."${table}"`)
        return { rows: structuredClone(this.live[table]) };
    }
    const specs = [
      {
        table: ARCHIVE_TABLES.documents,
        rows: this.documents,
        columns: [
          "source_key",
          "source_table",
          "source_id",
          "content_sha256",
          "document_json",
        ],
        keys: 4,
      },
      {
        table: ARCHIVE_TABLES.boards,
        rows: this.boards,
        columns: [
          "source_key",
          "source_snapshot_id",
          "board_sha256",
          "archive_board_id",
          "board_json",
        ],
        keys: 3,
      },
      {
        table: ARCHIVE_TABLES.members,
        rows: this.members,
        columns: [
          "source_key",
          "export_sha256",
          "source_table",
          "source_id",
          "content_sha256",
          "archive_board_id",
        ],
        keys: 4,
      },
      {
        table: ARCHIVE_TABLES.exports,
        rows: this.exports,
        columns: [
          "source_key",
          "export_sha256",
          "source_json",
          "counts_json",
          "checksum",
        ],
        keys: 2,
      },
    ];
    if (sql.startsWith("INSERT")) {
      if (this.failInsert) throw new Error("SYNTHETIC-SENSITIVE-driver-error");
      const spec = specs.find((s) =>
        sql.startsWith(`INSERT INTO ${s.table} `),
      )!;
      if (!spec) throw new Error("Unexpected live write");
      const row = Object.fromEntries(
        spec.columns.map((c, i) => [c, values[i]]),
      );
      const exists = spec.rows.some((r) =>
        spec.columns.slice(0, spec.keys).every((c) => r[c] === row[c]),
      );
      if (!exists) spec.rows.push(row);
      return {
        rows:
          !exists && sql.includes("RETURNING")
            ? [{ source_id: row.source_id }]
            : [],
      };
    }
    if (sql.includes(`FROM ${ARCHIVE_TABLES.members} m LEFT JOIN`)) {
      return {
        rows: this.members
          .filter(
            (r) => r.source_key === values[0] && r.export_sha256 === values[1],
          )
          .map((m) => {
            const d = this.documents.find((r) =>
              [
                "source_key",
                "source_table",
                "source_id",
                "content_sha256",
              ].every((key) => r[key] === m[key]),
            );
            return {
              ...m,
              document_json: this.corruptRead ? "corrupt" : d?.document_json,
            };
          }),
      };
    }
    if (sql.includes(`FROM ${ARCHIVE_TABLES.boards} WHERE`))
      return {
        rows: this.boards.filter(
          (r) =>
            r.source_key === values[0] &&
            r.source_snapshot_id === values[1] &&
            r.board_sha256 === values[2],
        ),
      };
    if (sql.includes(`FROM ${ARCHIVE_TABLES.exports} WHERE`))
      return {
        rows: this.exports.filter(
          (r) => r.source_key === values[0] && r.export_sha256 === values[1],
        ),
      };
    throw new Error("Unexpected SQL");
  }
}

describe("lossless source planning", () => {
  it("preserves exact JSON, hashes, revisions, source IDs and original boardId", () => {
    const f = fixture();
    f.tables.drafts = `  ${f.tables.drafts}  `;
    const p = planArchive(source, exportHash, f.tables);
    const archived = p.documents.find((d) => d.table === "drafts")!;
    expect(archived.raw).toBe(f.tables.drafts);
    expect(archived.value).toEqual(f.draft);
    expect(archived.hash).toBe(sha256(f.tables.drafts));
    expect(p.boards[0].sourceId).toBe("old-board");
    expect(p.boards[0].archiveId).not.toBe("old-board");
    expect(JSON.parse(p.boards[0].json)).toEqual({
      snapshot: f.snapshot,
      players: [f.player],
    });
  });
  it("archives old, current, and incomplete staging snapshots without publishing them", () => {
    const f = fixture();
    f.tables.boardSnapshots +=
      "\n" +
      JSON.stringify({
        ...f.snapshot,
        _id: "staging",
        status: "staging",
        playerCount: 100,
        importedCount: 0,
      });
    expect(planArchive(source, exportHash, f.tables).boards).toHaveLength(2);
  });
  it("includes empty sources explicitly", () => {
    const tables = Object.fromEntries(
      LEGACY_TABLES.map((t) => [t, ""]),
    ) as Record<LegacyTable, string>;
    const p = planArchive(
      { classification: "dev", deployment: "synthetic-empty" },
      exportHash,
      tables,
    );
    expect(p.documents).toEqual([]);
    expect(p.counts).toEqual({
      drafts: 0,
      boardHeads: 0,
      boardPlayers: 0,
      boardSnapshots: 0,
    });
  });
  it("scopes identical IDs from distinct deployments separately", () => {
    const a = plan();
    const b = planArchive(
      { ...source, deployment: "other" },
      exportHash,
      fixture().tables,
    );
    expect(a.sourceKey).not.toBe(b.sourceKey);
    expect(a.boards[0].archiveId).not.toBe(b.boards[0].archiveId);
  });
  it.each([
    [
      "duplicate source IDs",
      (f: ReturnType<typeof fixture>) => {
        f.tables.drafts += "\n" + f.tables.drafts;
      },
      "DUPLICATE_SOURCE_ID",
    ],
    [
      "orphan board",
      (f: ReturnType<typeof fixture>) => {
        f.tables.boardSnapshots = "";
      },
      "ORPHAN_SNAPSHOT_REFERENCE",
    ],
    [
      "missing players",
      (f: ReturnType<typeof fixture>) => {
        f.tables.boardPlayers = "";
      },
      "INCOMPLETE_READY_SNAPSHOT",
    ],
    [
      "bad revision",
      (f: ReturnType<typeof fixture>) => {
        f.tables.drafts = JSON.stringify({ ...f.draft, revision: 0 });
      },
      "INVALID_DRAFT",
    ],
    [
      "bad hash",
      (f: ReturnType<typeof fixture>) => {
        f.tables.drafts = JSON.stringify({
          ...f.draft,
          secretHash: "not-a-hash",
        });
      },
      "INVALID_DRAFT",
    ],
    [
      "malformed JSON",
      (f: ReturnType<typeof fixture>) => {
        f.tables.drafts = "{";
      },
      "INVALID_JSON",
    ],
    [
      "duplicate ordinal",
      (f: ReturnType<typeof fixture>) => {
        f.tables.boardPlayers +=
          "\n" + JSON.stringify({ ...f.player, _id: "another" });
      },
      "DUPLICATE_PLAYER",
    ],
  ] as const)("rejects %s before connecting", (_name, change, code) => {
    const f = fixture();
    change(f);
    expect(() => planArchive(source, exportHash, f.tables)).toThrow(code);
  });
  it("detects changes to historical revisions and raw snapshot content", () => {
    const f = fixture();
    const first = plan();
    f.tables.drafts = JSON.stringify({ ...f.draft, revision: 8 });
    expect(planArchive(source, exportHash, f.tables).checksum).not.toBe(
      first.checksum,
    );
    f.tables.boardPlayers = JSON.stringify({
      ...f.player,
      player: { ...f.player.player, name: "Changed" },
    });
    expect(
      planArchive(source, exportHash, f.tables).boards[0].archiveId,
    ).not.toBe(first.boards[0].archiveId);
  });
});

describe("append-only migration and reconciliation", () => {
  it("preserves live collisions, reconciles bytes/counts, and is idempotent", async () => {
    const db = new MemoryArchive();
    const before = canonical(db.live);
    const p = plan();
    const first = await applyArchive(db, p);
    expect(first.insertedDocuments).toBe(4);
    expect(first.liveDraftHashCollisions).toBe(1);
    expect(first.boardMappings).toBe(1);
    expect(canonical(db.live)).toBe(before);
    const second = await applyArchive(db, p);
    expect(second.insertedDocuments).toBe(0);
    expect(second.retainedDocuments).toBe(4);
    expect(second.checksum).toBe(first.checksum);
    expect(db.exports).toHaveLength(1);
    expect(db.boards).toHaveLength(1);
    expect(
      db.calls.some((s) => /^(UPDATE|DELETE|DROP|TRUNCATE|ALTER)/.test(s)),
    ).toBe(false);
    expect(db.calls.at(-1)).toBe("COMMIT");
  });
  it("retains earlier revisions when a later export is appended", async () => {
    const db = new MemoryArchive();
    await applyArchive(db, plan());
    const f = fixture();
    f.tables.drafts = JSON.stringify({ ...f.draft, revision: 8 });
    const newer = planArchive(source, sha256("new ZIP"), f.tables);
    const result = await applyArchive(db, newer);
    expect(result.insertedDocuments).toBe(1);
    expect(
      db.documents.filter((d) => d.source_table === "drafts"),
    ).toHaveLength(2);
    expect(db.exports).toHaveLength(2);
    await verifyArchive(db, plan());
    await verifyArchive(db, newer);
  });
  it("rolls back partial writes if a read-back checksum differs", async () => {
    const db = new MemoryArchive();
    db.corruptRead = true;
    await expect(applyArchive(db, plan())).rejects.toThrow(
      "ARCHIVE_CHECKSUM_MISMATCH",
    );
    expect(db.calls.at(-1)).toBe("ROLLBACK");
    expect(db.documents).toHaveLength(0);
  });
  it("sanitizes driver failures without leaking private values", async () => {
    const db = new MemoryArchive();
    db.failInsert = true;
    await expect(applyArchive(db, plan())).rejects.toThrow(
      "ARCHIVE_DATABASE_FAILURE",
    );
    expect(db.calls.at(-1)).toBe("ROLLBACK");
  });
  it("refuses a different database before DDL", async () => {
    const db = new MemoryArchive();
    db.database = "other";
    await expect(applyArchive(db, plan())).rejects.toThrow("TARGET_MISMATCH");
    expect(db.calls.some((s) => s.startsWith("CREATE"))).toBe(false);
  });
  it.each(["document", "membership", "board", "manifest"])(
    "detects corrupted %s during read-only verification",
    async (kind) => {
      const db = new MemoryArchive();
      await applyArchive(db, plan());
      if (kind === "document") db.documents[0].document_json = "changed";
      if (kind === "membership") db.members.pop();
      if (kind === "board") db.boards[0].archive_board_id = "changed";
      if (kind === "manifest") db.exports[0].counts_json = "{}";
      const count = db.calls.length;
      await expect(verifyArchive(db, plan())).rejects.toThrow();
      expect(db.calls.slice(count).every((s) => s.startsWith("SELECT"))).toBe(
        true,
      );
    },
  );
});

function syntheticZipEntries(): Record<string, Uint8Array> {
  const tables = fixture().tables;
  return {
    "README.md": strToU8("Synthetic export"),
    "_tables/documents.jsonl": strToU8(
      LEGACY_TABLES.map((name, id) => JSON.stringify({ name, id })).join("\n"),
    ),
    ...Object.fromEntries(
      LEGACY_TABLES.map((table) => [
        `${table}/documents.jsonl`,
        strToU8(tables[table]),
      ]),
    ),
  };
}
function zipOffsets(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  let at = view.getUint32(end + 16, true);
  const entries = [];
  for (let i = 0; i < view.getUint16(end + 10, true); i++) {
    const length = view.getUint16(at + 28, true);
    entries.push({
      central: at,
      local: view.getUint32(at + 42, true),
      name: new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + length)),
    });
    at +=
      46 +
      length +
      view.getUint16(at + 30, true) +
      view.getUint16(at + 32, true);
  }
  return { view, end, entries };
}
function streamedZip(duplicate = false) {
  const chunks: Uint8Array[] = [];
  const zip = new Zip((error, chunk) => {
    if (error) throw error;
    chunks.push(chunk);
  });
  for (let i = 0; i < (duplicate ? 2 : 1); i++) {
    const file = new ZipPassThrough("_tables/documents.jsonl");
    zip.add(file);
    file.push(new Uint8Array(), true);
  }
  zip.end();
  return Buffer.concat(chunks);
}

function syntheticZip64(sentinels: boolean) {
  const name = Buffer.from("_tables/documents.jsonl");
  const local = Buffer.alloc(30 + name.length + 20);
  local.writeUInt32LE(0x04034b50);
  local.writeUInt16LE(45, 4);
  local.writeUInt16LE(8, 6);
  local.writeUInt32LE(0xffffffff, 18);
  local.writeUInt32LE(0xffffffff, 22);
  local.writeUInt16LE(name.length, 26);
  local.writeUInt16LE(20, 28);
  name.copy(local, 30);
  local.writeUInt16LE(1, 30 + name.length);
  local.writeUInt16LE(16, 32 + name.length);
  const descriptor = Buffer.alloc(sentinels ? 16 : 24);
  descriptor.writeUInt32LE(0x08074b50);
  if (sentinels) {
    descriptor.writeUInt32LE(0xffffffff, 8);
    descriptor.writeUInt32LE(0xffffffff, 12);
  }
  const central = Buffer.alloc(46 + name.length + 28);
  central.writeUInt32LE(0x02014b50);
  central.writeUInt16LE(45, 4);
  central.writeUInt16LE(45, 6);
  central.writeUInt16LE(8, 8);
  for (const offset of [20, 24, 42]) central.writeUInt32LE(0xffffffff, offset);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt16LE(28, 30);
  name.copy(central, 46);
  central.writeUInt16LE(1, 46 + name.length);
  central.writeUInt16LE(24, 48 + name.length);
  const centralStart = local.length + descriptor.length;
  const zip64Start = centralStart + central.length;
  const end64 = Buffer.alloc(56);
  end64.writeUInt32LE(0x06064b50);
  end64.writeBigUInt64LE(44n, 4);
  end64.writeUInt16LE(45, 12);
  end64.writeUInt16LE(45, 14);
  end64.writeBigUInt64LE(1n, 24);
  end64.writeBigUInt64LE(1n, 32);
  end64.writeBigUInt64LE(BigInt(central.length), 40);
  end64.writeBigUInt64LE(BigInt(centralStart), 48);
  const locator = Buffer.alloc(20);
  locator.writeUInt32LE(0x07064b50);
  locator.writeBigUInt64LE(BigInt(zip64Start), 8);
  locator.writeUInt32LE(1, 16);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(centralStart, 16);
  return {
    bytes: Buffer.concat([local, descriptor, central, end64, locator, end]),
    descriptorStart: local.length,
    centralStart,
    zip64Start,
    extraStart: centralStart + 50 + name.length,
  };
}

describe("bounded JavaScript ZIP parsing", () => {
  it.each([0, 6] as const)(
    "preserves original text and plan checksums at compression level %s",
    (level) => {
      const entries = syntheticZipEntries();
      const raw = `  ${fixture().tables.drafts}\r\n`;
      entries["drafts/documents.jsonl"] = strToU8(raw);
      const bytes = zipSync(entries, { level });
      const tables = readLegacyZip(bytes);
      expect(tables.drafts).toBe(raw);
      const expected = { ...fixture().tables, drafts: raw };
      expect(tables).toEqual(expected);
      expect(planArchive(source, exportHash, tables)).toEqual(
        planArchive(source, exportHash, expected),
      );
    },
  );
  it("accepts a genuinely empty source and streaming data descriptors", () => {
    const expected = Object.fromEntries(
      LEGACY_TABLES.map((table) => [table, ""]),
    );
    expect(
      readLegacyZip(zipSync({ "_tables/documents.jsonl": new Uint8Array() })),
    ).toEqual(expected);
    expect(readLegacyZip(streamedZip())).toEqual(expected);
  });
  it("allows generated schemas without altering document text", () => {
    const entries = {
      ...syntheticZipEntries(),
      "drafts/generated_schema.jsonl": strToU8('"v.any()"\n'),
    };
    expect(readLegacyZip(zipSync(entries))).toEqual(fixture().tables);
  });
  it.each([false, true])(
    "accepts bounded ZIP64, Convex sentinel descriptors: %s",
    (sentinels) => {
      expect(readLegacyZip(syntheticZip64(sentinels).bytes)).toEqual(
        Object.fromEntries(LEGACY_TABLES.map((table) => [table, ""])),
      );
    },
  );
  it.each([
    "unsafe integer",
    "excess originalSize",
    "missing size extra",
    "inconsistent directory",
    "partial sentinel",
    "bad descriptor CRC",
    "bad local size",
  ])("rejects malformed ZIP64: %s", (kind) => {
    const { bytes, extraStart, zip64Start, centralStart, descriptorStart } =
      syntheticZip64(true);
    if (kind === "unsafe integer")
      bytes.writeBigUInt64LE(1n << 60n, extraStart);
    if (kind === "excess originalSize")
      bytes.writeBigUInt64LE(512n * 1024n * 1024n, extraStart);
    if (kind === "missing size extra")
      bytes.writeUInt16LE(0, centralStart + 30);
    if (kind === "inconsistent directory")
      bytes.writeBigUInt64LE(0n, zip64Start + 48);
    if (kind === "partial sentinel")
      bytes.writeUInt32LE(0, descriptorStart + 12);
    if (kind === "bad descriptor CRC")
      bytes.writeUInt32LE(1, descriptorStart + 4);
    if (kind === "bad local size") bytes.writeUInt32LE(1, 18);
    expect(() => readLegacyZip(bytes)).toThrow("ZIP_READ_FAILED");
  });
  it("rejects duplicate ZIP entry names rather than overwriting them", () => {
    expect(() => readLegacyZip(streamedZip(true))).toThrow("ZIP_READ_FAILED");
  });
  it.each([
    "../drafts/documents.jsonl",
    "/drafts/documents.jsonl",
    "drafts\\documents.jsonl",
    "drafts/../documents.jsonl",
    "other/documents.jsonl",
    "drafts/secret.txt",
    "drafts/documents.jsonl\0",
    "__proto__",
  ])("rejects unallowlisted pathname %s", (name) => {
    let bytes: Uint8Array;
    if (name === "__proto__") {
      // zipSync itself cannot construct this key; mutate equal-length headers.
      bytes = zipSync(syntheticZipEntries());
      const { entries } = zipOffsets(bytes);
      bytes.set(strToU8(name), entries[0].local + 30);
      bytes.set(strToU8(name), entries[0].central + 46);
    } else bytes = zipSync({ ...syntheticZipEntries(), [name]: strToU8("{}") });
    expect(() => readLegacyZip(bytes)).toThrow("ZIP_READ_FAILED");
  });
  it.each(["_tables/documents.jsonl", "drafts/documents.jsonl"])(
    "requires catalog and declared document entry %s",
    (name) => {
      const entries = syntheticZipEntries();
      delete entries[name];
      expect(() => readLegacyZip(zipSync(entries))).toThrow("ZIP_READ_FAILED");
    },
  );
  it("rejects documents not declared in the catalog", () => {
    const entries = syntheticZipEntries();
    entries["_tables/documents.jsonl"] = new Uint8Array();
    expect(() => readLegacyZip(zipSync(entries))).toThrow("ZIP_READ_FAILED");
  });
  it.each(["duplicate name", "duplicate id", "unknown table"])(
    "rejects catalog %s",
    (kind) => {
      const entries = syntheticZipEntries();
      const catalog = LEGACY_TABLES.map((name, id) => ({
        name: String(name),
        id,
      }));
      if (kind === "duplicate name") catalog[1].name = catalog[0].name;
      if (kind === "duplicate id") catalog[1].id = catalog[0].id;
      if (kind === "unknown table") catalog[1].name = "other";
      entries["_tables/documents.jsonl"] = strToU8(
        catalog.map((row) => JSON.stringify(row)).join("\n"),
      );
      expect(() => readLegacyZip(zipSync(entries))).toThrow("ZIP_READ_FAILED");
    },
  );
  it.each(["drafts/documents.jsonl", "_tables/documents.jsonl", "README.md"])(
    "rejects invalid UTF-8 in %s",
    (name) => {
      expect(() =>
        readLegacyZip(
          zipSync({
            ...syntheticZipEntries(),
            [name]: new Uint8Array([0xc0, 0xaf]),
          }),
        ),
      ).toThrow("ZIP_READ_FAILED");
    },
  );
  it.each([
    "drafts/documents.jsonl",
    "_tables/documents.jsonl",
    "drafts/generated_schema.jsonl",
  ])("rejects malformed JSONL in %s", (name) => {
    expect(() =>
      readLegacyZip(
        zipSync({
          ...syntheticZipEntries(),
          [name]: strToU8("{private-invalid"),
        }),
      ),
    ).toThrow("ZIP_READ_FAILED");
  });
  it("bounds input size, aggregate expansion, and per-entry originalSize", () => {
    const entries = syntheticZipEntries();
    const bytes = zipSync(entries);
    const sizes = Object.values(entries).map((entry) => entry.length);
    expect(() =>
      readLegacyZip(bytes, { compressedBytes: bytes.length - 1 }),
    ).toThrow("ZIP_READ_FAILED");
    expect(() =>
      readLegacyZip(bytes, {
        uncompressedBytes: sizes.reduce((a, b) => a + b, 0) - 1,
      }),
    ).toThrow("ZIP_READ_FAILED");
    expect(() =>
      readLegacyZip(bytes, { entryBytes: Math.max(...sizes) - 1 }),
    ).toThrow("ZIP_READ_FAILED");
  });
  it("rejects oversized metadata and aggregated compressed sizes before inflating", () => {
    const bytes = zipSync(syntheticZipEntries());
    const { view, entries } = zipOffsets(bytes);
    view.setUint32(entries[0].central + 24, 0xffffffff, true);
    expect(() => readLegacyZip(bytes)).toThrow("ZIP_READ_FAILED");
    view.setUint32(entries[0].central + 24, 16, true);
    for (const entry of entries)
      view.setUint32(entry.central + 20, bytes.length, true);
    expect(() =>
      readLegacyZip(bytes, { compressedBytes: bytes.length + 1 }),
    ).toThrow("ZIP_READ_FAILED");
  });
  it.each([
    "CRC",
    "local name",
    "signature",
    "overlap",
    "truncated payload",
    "understated size",
    "overstated size",
    "encryption",
    "multidisk",
    "symlink",
  ])("rejects malformed ZIP: %s", (kind) => {
    const bytes = zipSync(syntheticZipEntries());
    const { view, entries, end } = zipOffsets(bytes);
    const entry = entries[0];
    if (kind === "CRC") {
      view.setUint32(entry.central + 16, 0, true);
      view.setUint32(entry.local + 14, 0, true);
    }
    if (kind === "local name") bytes[entry.local + 30] = 0xff;
    if (kind === "signature") view.setUint32(entry.central, 0, true);
    if (kind === "overlap")
      view.setUint32(entries[1].central + 42, entry.local, true);
    if (kind === "truncated payload")
      view.setUint32(entry.central + 20, bytes.length, true);
    if (kind === "understated size" || kind === "overstated size") {
      const size = kind === "understated size" ? 1 : 100;
      view.setUint32(entry.central + 24, size, true);
      view.setUint32(entry.local + 22, size, true);
    }
    if (kind === "encryption") {
      view.setUint16(entry.central + 8, 1, true);
      view.setUint16(entry.local + 6, 1, true);
    }
    if (kind === "multidisk") view.setUint16(end + 4, 1, true);
    if (kind === "symlink")
      view.setUint32(entry.central + 38, 0xa0000000, true);
    expect(() => readLegacyZip(bytes)).toThrow("ZIP_READ_FAILED");
  });
  it("rejects truncated and non-ZIP data with a sanitized error", () => {
    const bytes = zipSync(syntheticZipEntries());
    for (const invalid of [
      new Uint8Array(),
      strToU8("SENSITIVE-NOT-A-ZIP"),
      bytes.subarray(0, bytes.length - 1),
    ]) {
      expect(() => readLegacyZip(invalid)).toThrow("ZIP_READ_FAILED");
    }
  });
});

describe("admin CLI guards", () => {
  it("requires source and exact target confirmation", () => {
    const digest = confirmationDigest([plan()]);
    expect(() =>
      confirmApply(digest, digest, "my_db.ambiance", "my_db"),
    ).not.toThrow();
    for (const args of [
      [undefined, "my_db.ambiance", "my_db"],
      ["wrong", "my_db.ambiance", "my_db"],
      [digest, "my_db.main", "my_db"],
      [digest, "my_db.ambiance", "other"],
    ]) {
      expect(() => confirmApply(digest, args[0], args[1], args[2]!)).toThrow(
        "CONFIRMATION_REQUIRED",
      );
    }
  });
  it("rejects public artifact paths before reading", async () => {
    await expect(readPrivate("public/export.zip", 100)).rejects.toThrow(
      "PRIVATE_PATH_REQUIRED",
    );
  });
  it("rejects conflicting modes before reading artifacts or opening a connection", async () => {
    await expect(main(["--apply", "--verify-only"], {})).rejects.toThrow(
      "CONFLICTING_MODES",
    );
  });
  it("has help without touching any credentials", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      await main(["--help"], {});
      expect(log).toHaveBeenCalledOnce();
    } finally {
      log.mockRestore();
    }
  });
});
