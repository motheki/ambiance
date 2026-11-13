import { expect, mock, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { getFunctionName } from "convex/server";
import {
  createOperatorSession,
  main,
  saveProgress,
} from "../../scripts/convex/refresh";
import type {
  OperatorProgress,
  RefreshResult,
} from "../../scripts/convex/operator";

const deployment = "synthetic-pelican-449";
const now = Date.UTC(2026, 10, 13);
const progress: OperatorProgress = {
  version: 1,
  deployment,
  mode: "write",
  from: 1920,
  to: 2026,
  retention: { currentSeason: 2026, completedSeasons: 106 },
  startedAt: now,
  updatedAt: now,
  state: "failed",
  seasons: [{ season: 1920, outcome: "failed", error: "REFRESH_FAILED" }],
};

test("adapter routes one exact paid refresh action and read-only status query without exposing credentials or usage", async () => {
  type Connection = Parameters<typeof createOperatorSession>[0];
  const query = mock<Connection["client"]["query"]>();
  const action = mock<Connection["client"]["action"]>();
  query.mockResolvedValue({ latest: null });
  action.mockResolvedValue(null);
  const readUsage = mock(async () => {
    throw new Error("not available");
  });
  const target = createOperatorSession({
    deployment,
    url: `https://${deployment}.convex.cloud`,
    type: "dev",
    client: { query, action, setAdminAuth: mock(() => {}) },
    readUsage,
  });
  for (const dryRun of [true, false]) {
    const args = {
      deployment,
      season: 1920,
      dryRun,
      retention: progress.retention,
    };
    await target.refresh(args);
    const call = action.mock.calls.at(-1)!;
    expect(getFunctionName(call[0])).toBe("nflverse/refresh:refreshSeason");
    expect(call[1]).toEqual(args);
  }
  expect(action).toHaveBeenCalledTimes(2);
  await target.status(1920);
  expect(query).toHaveBeenCalledTimes(1);
  expect(getFunctionName(query.mock.calls[0][0])).toBe(
    "nflverse/storage:status",
  );
  expect(query.mock.calls[0][1]).toEqual({ season: 1920 });
  expect(readUsage).not.toHaveBeenCalled();
  expect(target).not.toHaveProperty("readUsage");
  expect(target).not.toHaveProperty("readLedger");
  expect(target).not.toHaveProperty("client");
});

test("progress is valid JSON replaced atomically, private to the user, and leaves no staging files", async () => {
  await mkdir(".tmp", { recursive: true });
  const dir = await mkdtemp(".tmp/convex-operator-test-");
  try {
    const path = `${dir}/nested/progress.json`;
    await saveProgress(path, progress);
    expect(JSON.parse(await readFile(path, "utf8"))).toEqual(progress);
    const next = { ...progress, state: "running" as const, seasons: [] };
    await saveProgress(path, next);
    expect(JSON.parse(await readFile(path, "utf8"))).toEqual(next);
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect(await readdir(`${dir}/nested`)).toEqual(["progress.json"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("failed atomic replacement cleans its staging file and preserves the original target", async () => {
  await mkdir(".tmp", { recursive: true });
  const dir = await mkdtemp(".tmp/convex-operator-test-");
  try {
    await mkdir(`${dir}/progress.json`);
    await expect(
      saveProgress(`${dir}/progress.json`, progress),
    ).rejects.toThrow();
    expect((await stat(`${dir}/progress.json`)).isDirectory()).toBe(true);
    expect(await readdir(dir)).toEqual(["progress.json"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("progress writer rejects paths outside .tmp before opening files", async () => {
  for (const path of [
    ".env",
    "progress.json",
    ".tmp/../progress.json",
    "/tmp/progress.json",
  ])
    await expect(saveProgress(path, progress)).rejects.toThrow(
      "PROGRESS_FILE_MUST_BE_JSON_UNDER_TMP",
    );
});

test("restart never trusts a local completion receipt to skip checkpoint-backed refresh", async () => {
  await mkdir(".tmp", { recursive: true });
  const dir = await mkdtemp(".tmp/convex-operator-test-");
  const refresh = mock(
    async (args: { season: number }): Promise<RefreshResult> => ({
      season: args.season,
      generation: "existing" as RefreshResult["generation"],
      outcome: "noop",
      fingerprint: "fingerprint",
      admitted: true,
      violations: [],
      playDetailRetained: true,
      estimate: {
        objects: 1,
        changedObjects: 0,
        reusedObjects: 1,
        removedObjects: 0,
        jsonBytes: 1,
        nativeIndexBytes: 1,
        writeBytes: 0,
        seasonPeakBytes: 1,
        globalPeakBytes: 1,
      },
    }),
  );
  try {
    const path = `${dir}/progress.json`;
    // Even stale, corrupted or foreign receipts must not authorize skipping work.
    await writeFile(
      path,
      '{"state":"complete","credential":"synthetic-secret"',
    );
    const emit = mock(() => {});
    await main(
      [
        "--deployment",
        deployment,
        "--from",
        "1920",
        "--to",
        "1921",
        "--write",
        "--confirm-deployment",
        deployment,
        "--progress-file",
        path,
      ],
      {
        now: () => now,
        emit,
        saveProgress,
        connect: async () => ({
          deployment,
          type: "dev",
          url: `https://${deployment}.convex.cloud`,
          refresh,
          status: async () => {
            throw new Error("unexpected status query");
          },
        }),
      },
    );
    expect(refresh.mock.calls.map(([args]) => args.season)).toEqual([
      1920, 1921,
    ]);
    const contents = await readFile(path, "utf8");
    expect(JSON.parse(contents)).toMatchObject({
      state: "complete",
      seasons: [
        { season: 1920, outcome: "noop" },
        { season: 1921, outcome: "noop" },
      ],
    });
    expect(contents).not.toContain("synthetic-secret");
    expect(JSON.stringify(emit.mock.calls)).not.toContain("synthetic-secret");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test.each([
  { args: ["--help"], exitCode: 0, output: "Usage: data:refresh" },
  { args: ["--budget-check"], exitCode: 1, output: "INVALID_ARGUMENTS" },
  {
    args: ["--deployment", deployment, "--from", "1920", "--write=false"],
    exitCode: 1,
    output: "INVALID_ARGUMENTS",
  },
])(
  "CLI exits $exitCode without authentication for $args",
  ({ args, exitCode, output }) => {
    const child = Bun.spawnSync(
      [
        process.execPath,
        "--no-env-file",
        "run",
        "scripts/convex/refresh.ts",
        ...args,
      ],
      {
        env: { PATH: process.env.PATH },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    expect(child.exitCode).toBe(exitCode);
    expect(
      new TextDecoder().decode(exitCode ? child.stderr : child.stdout),
    ).toContain(output);
  },
);
