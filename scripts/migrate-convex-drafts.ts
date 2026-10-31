#!/usr/bin/env -S npx tsx
/**
 * Private, append-only administrator migration; never an app route.
 * Uses pg/tsx and bounded, in-memory fflate ZIP parsing; JavaScript/TypeScript only.
 *
 * 1. Export each classified deployment using the installed Convex CLI. Keep
 *    credentials in the child environment, capture CLI output (never relay it),
 *    and use umask 077. No deploy, import, public query, or source mutation.
 * 2. Place ZIPs and manifest.json under ignored data/private-legacy-migration/.
 *    Manifest: { version: 1, sources: [{ classification, deployment, zip,
 *    sha256 }] }. zip is a basename. sha256 is the ZIP's SHA-256. Empty sources
 *    must be included. Explicitly inventory ALL applicable deployments first;
 *    inaccessible deployments are blockers, not evidence of empty tables.
 * 3. node --env-file=.env.local --import tsx scripts/migrate-convex-drafts.ts
 *    --manifest data/private-legacy-migration/manifest.json
 *    Defaults to offline dry-run. Review classifications, counts, source digest.
 * 4. Add --apply --confirm-target my_db.ambiance --confirm-source-sha256 DIGEST
 *    to confirm exactly those immutable exports and the existing target.
 *    After success rerun with --verify-only (read-only) or --apply (idempotent).
 *
 * Keep the source quiescent or re-export and compare source aggregate checksums
 * after migration before claiming completion. Preserve private artifacts until
 * the migration owner approves retention/deletion. Never put them in public/.
 * No live draft promotion: collisions and original state.boardId remain archived.
 */
import { execFile } from "node:child_process";
import { lstat, readFile, realpath } from "node:fs/promises";
import { basename, dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";
import { Client } from "pg";
import { connectionConfig, type Environment } from "../src/lib/motherduck";
import {
  applyArchive,
  canonical,
  LEGACY_TABLES,
  LEGACY_ZIP_LIMITS,
  MigrationError,
  planArchive,
  readLegacyZip,
  sha256,
  verifyArchive,
  type ArchivePlan,
  type Source,
} from "../src/lib/legacy-draft-migration";
const exec = promisify(execFile);
const privateRoot = resolve("data/private-legacy-migration");

/** Reject symlinks, public/tracked paths, non-owner access, and oversized files. */
export async function readPrivate(
  path: string,
  maxBytes: number,
): Promise<Buffer> {
  const absolute = resolve(path);
  if (!absolute.startsWith(privateRoot + sep))
    throw new MigrationError("PRIVATE_PATH_REQUIRED");
  const stat = await lstat(absolute);
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    (stat.mode & 0o077) !== 0 ||
    (process.getuid && stat.uid !== process.getuid()) ||
    stat.size > maxBytes ||
    (await realpath(absolute)) !== absolute
  )
    throw new MigrationError("UNSAFE_PRIVATE_FILE");
  // Check every ancestor inside the artifact root, including the root itself.
  for (
    let dir = dirname(absolute);
    dir.startsWith(privateRoot);
    dir = dirname(dir)
  ) {
    const s = await lstat(dir);
    if (!s.isDirectory() || s.isSymbolicLink() || (s.mode & 0o077) !== 0)
      throw new MigrationError("UNSAFE_PRIVATE_DIRECTORY");
  }
  try {
    await exec("git", ["check-ignore", "-q", "--", absolute]);
    const tracked = await exec("git", ["ls-files", "--", absolute]);
    if (tracked.stdout.trim()) throw new Error();
  } catch {
    throw new MigrationError("IGNORED_ARTIFACT_REQUIRED");
  }
  return readFile(absolute);
}

export async function loadPlans(path: string): Promise<ArchivePlan[]> {
  const bytes = await readPrivate(path, 1024 * 1024);
  let manifest;
  try {
    manifest = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new MigrationError("INVALID_MANIFEST");
  }
  if (
    manifest?.version !== 1 ||
    !Array.isArray(manifest.sources) ||
    !manifest.sources.length
  )
    throw new MigrationError("INVALID_MANIFEST");
  const plans: ArchivePlan[] = [];
  for (const entry of manifest.sources) {
    if (
      !entry ||
      typeof entry.zip !== "string" ||
      basename(entry.zip) !== entry.zip ||
      !/^[a-f0-9]{64}$/.test(entry.sha256)
    )
      throw new MigrationError("INVALID_MANIFEST");
    const zip = await readPrivate(
      resolve(dirname(path), entry.zip),
      LEGACY_ZIP_LIMITS.compressedBytes,
    );
    if (sha256(zip) !== entry.sha256)
      throw new MigrationError("EXPORT_CHECKSUM_MISMATCH");
    const source: Source = {
      classification: entry.classification,
      deployment: entry.deployment,
    };
    const plan = planArchive(source, entry.sha256, readLegacyZip(zip));
    if (plans.some((p) => p.sourceKey === plan.sourceKey))
      throw new MigrationError("DUPLICATE_SOURCE");
    plans.push(plan);
  }
  return plans.sort((a, b) => a.sourceKey.localeCompare(b.sourceKey));
}
export function confirmationDigest(plans: ArchivePlan[]): string {
  return sha256(
    canonical(plans.map((p) => [p.sourceKey, p.exportHash, p.checksum])),
  );
}
export function confirmApply(
  digest: string,
  source: string | undefined,
  target: string | undefined,
  database: string,
): void {
  if (source !== digest || target !== "my_db.ambiance" || database !== "my_db")
    throw new MigrationError("CONFIRMATION_REQUIRED");
}
export async function main(
  args = process.argv.slice(2),
  environment: Environment = process.env,
): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      manifest: {
        type: "string",
        default: "data/private-legacy-migration/manifest.json",
      },
      apply: { type: "boolean", default: false },
      "verify-only": { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      "confirm-target": { type: "string" },
      "confirm-source-sha256": { type: "string" },
      help: { type: "boolean", default: false },
    },
  });
  if (values.help) {
    console.log(
      "Usage: migrate-convex-drafts.ts --manifest PRIVATE_PATH [--dry-run | --verify-only | --apply --confirm-target my_db.ambiance --confirm-source-sha256 DIGEST]. Defaults to offline dry-run; writes only private legacy archive tables.",
    );
    return;
  }
  if (
    [values.apply, values["verify-only"], values["dry-run"]].filter(Boolean)
      .length > 1
  )
    throw new MigrationError("CONFLICTING_MODES");
  const plans = await loadPlans(values.manifest);
  const digest = confirmationDigest(plans);
  console.log(
    JSON.stringify({
      mode: values.apply
        ? "apply"
        : values["verify-only"]
          ? "verify-only"
          : "dry-run",
      target: "my_db.ambiance (existing database; private archive only)",
      sourceDigest: digest,
      sources: plans.map((p) => ({
        classification: p.source.classification,
        counts: p.counts,
        checksum: p.checksum,
      })),
    }),
  );
  if (!values.apply && !values["verify-only"]) return;
  const config = connectionConfig(environment);
  if (config.database !== "my_db") throw new MigrationError("TARGET_MISMATCH");
  if (values.apply)
    confirmApply(
      digest,
      values["confirm-source-sha256"],
      values["confirm-target"],
      config.database,
    );
  const client = new Client({
    ...config,
    application_name: "ambiance-legacy-admin-migration",
  });
  client.on("error", () => {}); // Never emit unsanitized background driver errors.
  try {
    await client.connect();
    for (const plan of plans) {
      if (values["verify-only"]) {
        await verifyArchive(client, plan);
        console.log(
          JSON.stringify({
            verified: true,
            counts: plan.counts,
            checksum: plan.checksum,
            boardMappings: plan.boards.length,
          }),
        );
      } else console.log(JSON.stringify(await applyArchive(client, plan)));
    }
    console.log(
      JSON.stringify({
        verifiedSources: plans.length,
        verifiedDocuments: plans.reduce(
          (n, p) => n + LEGACY_TABLES.reduce((c, t) => c + p.counts[t], 0),
          0,
        ),
      }),
    );
  } finally {
    await client.end().catch(() => {});
  }
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch((error: unknown) => {
    // NEVER print arbitrary messages, stacks, driver errors, values, hashes of
    // individual documents, credentials or recovery capabilities.
    console.error(
      error instanceof MigrationError
        ? `Migration failed: ${error.code}`
        : "Migration failed: PRIVATE_DETAILS_SUPPRESSED",
    );
    process.exitCode = 1;
  });
}
