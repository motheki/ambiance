import { expect, mock, test } from "bun:test";
import { defaultRetention, retainPlays } from "../../convex/compact";
import {
  HELP,
  parseOperatorArgs,
  runOperator,
  type OperatorOptions,
  type OperatorSession,
  type OperatorProgress,
  type RefreshArgs,
  type RefreshResult,
} from "../../scripts/convex/operator";
import { main } from "../../scripts/convex/refresh";

const deployment = "synthetic-pelican-449";
const now = Date.UTC(2026, 10, 13, 12);
const baseArgs = ["--deployment", deployment, "--from", "2025"];
const writeFlags = ["--write", "--confirm-deployment", deployment];
function options(...args: string[]): OperatorOptions {
  return parseOperatorArgs([...baseArgs, ...args], new Date(now))!;
}
function result(
  args: RefreshArgs,
  overrides: Partial<RefreshResult> = {},
): RefreshResult {
  return {
    season: args.season,
    generation: args.dryRun
      ? null
      : (`generation-${args.season}` as RefreshResult["generation"]),
    outcome: args.dryRun ? "planned" : "published",
    fingerprint: `fingerprint-${args.season}`,
    admitted: true,
    violations: [],
    playDetailRetained: retainPlays(args.season, args.retention),
    // Deliberately far above every former financial ceiling.
    estimate: {
      objects: 200,
      changedObjects: 180,
      reusedObjects: 20,
      removedObjects: 10,
      jsonBytes: 1_000_000_000_000,
      nativeIndexBytes: 2_000_000_000_000,
      writeBytes: 3_000_000_000_000,
      seasonPeakBytes: 4_000_000_000_000,
      globalPeakBytes: 5_000_000_000_000,
    },
    ...overrides,
  };
}
function harness(overrides: Partial<OperatorSession> = {}) {
  const events: string[] = [];
  const session: OperatorSession = {
    deployment,
    type: "dev",
    url: `https://${deployment}.convex.cloud`,
    refresh: mock(async (args) => {
      events.push(`${args.dryRun ? "plan" : "write"}:${args.season}`);
      return result(args);
    }),
    status: mock(async (season) => {
      events.push(`status:${season}`);
      return { root: "root", globalBytes: 42, latest: null };
    }),
    ...overrides,
  };
  const deps = {
    connect: mock(async () => session),
    now: () => now,
    emit: mock<(value: unknown) => void>(() => {}),
    saveProgress: mock<
      (path: string, progress: OperatorProgress) => Promise<void>
    >(async () => {}),
  };
  return { session, deps, events };
}

test("defaults to a single dry run with backend all-history retention", () => {
  const o = options();
  expect(o).toMatchObject({
    from: 2025,
    to: 2025,
    mode: "dry-run",
    continueOnError: false,
  });
  expect(o.retention).toEqual(defaultRetention(new Date(now)));
  expect(o.retention).toEqual({ currentSeason: 2026, completedSeasons: 106 });
  expect(o).not.toHaveProperty("budget");
  expect(o).not.toHaveProperty("io");
  expect(o.progressFile).toBeUndefined();
  for (const month of [0, 1, 2, 11]) {
    const date = new Date(Date.UTC(2026, month, 1));
    expect(parseOperatorArgs(baseArgs, date)?.retention).toEqual(
      defaultRetention(date),
    );
  }
  expect(parseOperatorArgs(["--help"])).toBeNull();
});

test("explicit full range and retention have no five-season or financial caps", () => {
  expect(
    options("--from", "1920", "--to", "2026", ...writeFlags),
  ).toMatchObject({ from: 1920, to: 2026 });
  expect(
    options("--retention-completed-seasons", "1000").retention.completedSeasons,
  ).toBe(1000);
  expect(options("--retention-current-season", "2020").retention).toEqual({
    currentSeason: 2020,
    completedSeasons: 100,
  });
});

test.each(
  [
    ["--budget-check"],
    ["--season-budget-mib", "96"],
    ["--global-budget-mib", "900"],
    ["--write-budget-mib", "64"],
    ["--monthly-io-budget-mb", "900"],
    ["--io-multiplier", "4"],
    ["--io-reserve-mb", "16"],
    ["--acknowledge-deployment-only-usage"],
    ["--deploy-key", "synthetic-secret"],
  ].map((args) => ({ args })),
)("removed policy and credential flags are rejected: $args", ({ args }) => {
  expect(() => options(...args)).toThrow("INVALID_ARGUMENTS");
});

test.each(
  [
    ["--write"],
    ["--write", "--confirm-deployment", "synthetic-other-123"],
    ["--status", "--dry-run"],
    ["--status", "--write"],
    ["--dry-run", "--write"],
    ["--write=false"],
    ["--dry-run=false"],
    ["--write", "false"],
    ["--from", "1919"],
    ["--from", "2026", "--to", "2025"],
    ["--to", "2027"],
    ["--from", "NaN"],
    ["--from", "Infinity"],
    ["--from", "2025.5"],
    ["--from", "1e3"],
    ["--from", "-1"],
    ["--to", "9007199254740992"],
    ["--retention-current-season", "1919"],
    ["--retention-current-season", "2201"],
    ["--retention-completed-seasons", "-1"],
    ["--retention-completed-seasons", "0.5"],
    ["--retention-completed-seasons", "Infinity"],
    ["--deployment", "prod:synthetic-pelican-449"],
    ["--progress-file", "credentials.json"],
    ["--progress-file", ".tmp/../credentials.json"],
    ["--progress-file", ".tmp/.env"],
    ["--progress-file", "/tmp/progress.json"],
  ].map((args) => ({ args })),
)("invalid or ambiguous arguments are rejected: $args", ({ args }) => {
  expect(() => options(...args)).toThrow();
});

test("both deployment and starting year are required", () => {
  for (const args of [
    [],
    ["--deployment", deployment],
    ["--from", "1920"],
    ["--to", "2026"],
  ])
    expect(() => parseOperatorArgs(args, new Date(now))).toThrow();
});

test.each([
  { from: NaN },
  { to: Infinity },
  { from: 1919 },
  { to: 2027 },
  { from: 2025.5 },
  { from: 2026, to: 2025 },
  { mode: "budget-check" },
  { mode: "false" },
  { continueOnError: "false" },
  { retention: { currentSeason: 2026, completedSeasons: -1 } },
])(
  "direct callers cannot bypass target/range validation: %j",
  async (change) => {
    const h = harness();
    await expect(
      runOperator({ ...options(), ...change } as OperatorOptions, h.deps),
    ).rejects.toThrow();
    expect(h.deps.connect).not.toHaveBeenCalled();
  },
);

test("dry run passes dryRun:true once; confirmations alone cannot turn it into a write", async () => {
  const h = harness({ type: "prod" });
  const opts = options(
    "--confirm-deployment",
    deployment,
    "--confirm-production-write",
    deployment,
  );
  await runOperator(opts, h.deps);
  expect(h.events).toEqual(["plan:2025"]);
  expect(h.session.refresh).toHaveBeenCalledWith({
    deployment,
    season: 2025,
    dryRun: true,
    retention: opts.retention,
  });
  expect(h.session.status).not.toHaveBeenCalled();
  expect(h.deps.saveProgress).not.toHaveBeenCalled();
});

test("writes pass dryRun:false once without preplan, budget, admission, ledger or telemetry", async () => {
  const h = harness();
  const readUsage = mock(async () => {
    throw new Error("telemetry unavailable");
  });
  const readLedger = mock(async () => {
    throw new Error("legacy ledger unavailable");
  });
  Object.assign(h.session, { readUsage, readLedger });
  const opts = options(...writeFlags, "--retention-completed-seasons", "0");
  const summary = await runOperator(opts, h.deps);
  expect(h.events).toEqual(["write:2025"]);
  expect(h.session.refresh).toHaveBeenCalledWith({
    deployment,
    season: 2025,
    dryRun: false,
    retention: opts.retention,
  });
  expect(readUsage).not.toHaveBeenCalled();
  expect(readLedger).not.toHaveBeenCalled();
  expect(summary.complete).toBe(true);
});

test("write confirmation precedes auth and production confirmation precedes every query/action/local write", async () => {
  const h = harness({ type: "prod" });
  await expect(
    runOperator({ ...options(), mode: "write" }, h.deps),
  ).rejects.toThrow("WRITE_REQUIRES");
  expect(h.deps.connect).not.toHaveBeenCalled();
  for (const flags of [
    [],
    ["--confirm-production-write", "synthetic-other-123"],
  ]) {
    await expect(
      runOperator(
        options(
          ...writeFlags,
          "--continue-on-error",
          "--progress-file",
          ".tmp/progress.json",
          ...flags,
        ),
        h.deps,
      ),
    ).rejects.toThrow("PRODUCTION_WRITE");
  }
  expect(h.session.refresh).not.toHaveBeenCalled();
  expect(h.session.status).not.toHaveBeenCalled();
  expect(h.deps.saveProgress).not.toHaveBeenCalled();
  await runOperator(
    options(...writeFlags, "--confirm-production-write", deployment),
    h.deps,
  );
  expect(h.events).toEqual(["write:2025"]);
});

test.each([
  { deployment: "synthetic-other-123" },
  { url: `https://${deployment}.convex.cloud/` },
  { url: "https://example.invalid" },
  { type: "preview" },
])(
  "target mismatch is fatal even with continue-on-error: %j",
  async (change) => {
    const h = harness(change);
    await expect(
      runOperator(options(...writeFlags, "--continue-on-error"), h.deps),
    ).rejects.toThrow("TARGET_MISMATCH");
    expect(h.session.refresh).not.toHaveBeenCalled();
    expect(h.session.status).not.toHaveBeenCalled();
  },
);

test("authorization errors are sanitized and never retried", async () => {
  const h = harness();
  h.deps.connect.mockRejectedValue(new Error("Bearer synthetic-secret"));
  await expect(
    runOperator(options("--continue-on-error"), h.deps),
  ).rejects.toThrow(/^AUTHORIZATION_FAILED$/);
  expect(h.deps.connect).toHaveBeenCalledTimes(1);
  expect(h.deps.emit).not.toHaveBeenCalled();
});

test("status is read-only and allowlists latest fields without cursorSecret or raw errors", async () => {
  const h = harness({
    type: "prod",
    status: mock(async () => ({
      active: "generation",
      root: "root",
      fingerprint: "fingerprint",
      storedBytes: 42,
      globalBytes: 100,
      pending: null,
      cursorSecret: "synthetic-secret",
      latest: {
        _id: "generation",
        season: 2025,
        state: "failed",
        writtenBytes: 42,
        cursorSecret: "synthetic-secret",
        error: "Bearer synthetic-secret",
        metadata: { cursorSecret: "synthetic-secret" },
        pendingSource: { key: "synthetic-secret" },
      },
    })),
  });
  await runOperator(options("--status"), h.deps);
  expect(h.session.refresh).not.toHaveBeenCalled();
  expect(h.session.status).toHaveBeenCalledWith(2025);
  expect(h.deps.emit.mock.calls[1][0]).toEqual({
    season: 2025,
    status: {
      active: "generation",
      root: "root",
      fingerprint: "fingerprint",
      storedBytes: 42,
      globalBytes: 100,
      pending: null,
      latest: {
        _id: "generation",
        season: 2025,
        state: "failed",
        writtenBytes: 42,
      },
    },
  });
  expect(JSON.stringify(h.deps.emit.mock.calls)).not.toContain(
    "synthetic-secret",
  );
});

test.each(["dry-run", "status", "write"] as const)(
  "full history %s is strictly serial and calls once per season",
  async (mode) => {
    let inFlight = 0;
    const order: string[] = [];
    const step = async (season: number) => {
      expect(inFlight++).toBe(0);
      order.push(`start:${season}`);
      await Promise.resolve();
      order.push(`end:${season}`);
      inFlight--;
    };
    const h = harness({
      refresh: mock(async (args) => {
        await step(args.season);
        return result(args);
      }),
      status: mock(async (season) => {
        await step(season);
        return { latest: null };
      }),
    });
    const summary = await runOperator(
      options(
        "--from",
        "1920",
        "--to",
        "2026",
        ...(mode === "write" ? writeFlags : [`--${mode}`]),
      ),
      h.deps,
    );
    expect(summary).toMatchObject({
      attempted: 107,
      succeeded: 107,
      failed: [],
      unattempted: 0,
      complete: true,
    });
    expect(order).toEqual(
      Array.from({ length: 107 }, (_, i) => [
        `start:${1920 + i}`,
        `end:${1920 + i}`,
      ]).flat(),
    );
    expect(
      mode === "status" ? h.session.status : h.session.refresh,
    ).toHaveBeenCalledTimes(107);
  },
);

test("resume rechecks every season through backend checkpoint fastpath, never a local skip or duplicate plan", async () => {
  const published = new Set<number>();
  const downloaded: number[] = [];
  let fail = true;
  const refresh = mock<OperatorSession["refresh"]>(async (args) => {
    expect(args.dryRun).toBe(false);
    if (published.has(args.season)) {
      const old = result(args);
      return {
        ...old,
        outcome: "noop",
        estimate: {
          ...old.estimate,
          changedObjects: 0,
          reusedObjects: 200,
          removedObjects: 0,
          writeBytes: 0,
        },
      };
    }
    if (args.season === 1921 && fail) throw new Error("synthetic-secret");
    downloaded.push(args.season);
    published.add(args.season);
    return result(args);
  });
  const opts = options(
    ...writeFlags,
    "--from",
    "1920",
    "--to",
    "1922",
    "--continue-on-error",
  );
  const first = harness({ refresh });
  await expect(runOperator(opts, first.deps)).rejects.toThrow(
    "SEASONS_FAILED: 1921",
  );
  expect(downloaded).toEqual([1920, 1922]);
  fail = false;
  const resumed = harness({ refresh }); // New process, no local progress required.
  expect((await runOperator(opts, resumed.deps)).complete).toBe(true);
  expect(downloaded).toEqual([1920, 1922, 1921]);
  expect(refresh.mock.calls.map(([args]) => args.season)).toEqual([
    1920, 1921, 1922, 1920, 1921, 1922,
  ]);
  expect(
    resumed.deps.emit.mock.calls
      .slice(1, 4)
      .map(([value]) => (value as { result: RefreshResult }).result.outcome),
  ).toEqual(["noop", "published", "noop"]);
});

test.each(["dry-run", "status", "write"] as const)(
  "continue-on-error %s records failures once, attempts later seasons, and rejects overall",
  async (mode) => {
    const attempted: number[] = [];
    const step = (season: number) => {
      attempted.push(season);
      if (season === 1920 || season === 1922)
        throw new Error("Bearer synthetic-secret");
    };
    const h = harness({
      refresh: mock(async (args) => {
        step(args.season);
        return result(args);
      }),
      status: mock(async (season) => {
        step(season);
        return { latest: null };
      }),
    });
    await expect(
      runOperator(
        options(
          "--from",
          "1920",
          "--to",
          "1923",
          "--continue-on-error",
          "--progress-file",
          ".tmp/convex/progress.json",
          ...(mode === "write" ? writeFlags : [`--${mode}`]),
        ),
        h.deps,
      ),
    ).rejects.toThrow(/^SEASONS_FAILED: 1920,1922$/);
    expect(attempted).toEqual([1920, 1921, 1922, 1923]);
    expect(h.deps.emit).toHaveBeenLastCalledWith({
      summary: {
        mode,
        from: 1920,
        to: 1923,
        attempted: 4,
        succeeded: 2,
        failed: [1920, 1922],
        unattempted: 0,
        complete: false,
      },
    });
    const saved = h.deps.saveProgress.mock.calls.at(-1)![1];
    expect(saved.state).toBe("failed");
    expect(
      saved.seasons.filter((s) => s.outcome === "failed").map((s) => s.season),
    ).toEqual([1920, 1922]);
    expect(JSON.stringify([saved, h.deps.emit.mock.calls])).not.toContain(
      "synthetic-secret",
    );
  },
);

test("default failure stops without retry and reports unattempted seasons, never complete", async () => {
  const h = harness({
    refresh: mock(async () => {
      throw new Error("synthetic-secret");
    }),
  });
  await expect(
    runOperator(
      options(...writeFlags, "--from", "1920", "--to", "2026"),
      h.deps,
    ),
  ).rejects.toThrow("SEASONS_FAILED: 1920");
  expect(h.session.refresh).toHaveBeenCalledTimes(1);
  expect(h.deps.emit).toHaveBeenLastCalledWith({
    summary: {
      mode: "write",
      from: 1920,
      to: 2026,
      attempted: 1,
      succeeded: 0,
      failed: [1920],
      unattempted: 106,
      complete: false,
    },
  });
});

test.each([
  { season: 2024 },
  { outcome: "planned" },
  { outcome: "rejected" },
  { generation: null },
  { fingerprint: "" },
  { playDetailRetained: false },
  { estimate: {} },
])(
  "wrong or incomplete write result cannot claim success: %j",
  async (change) => {
    const h = harness({
      refresh: mock(
        async (args) => ({ ...result(args), ...change }) as RefreshResult,
      ),
    });
    await expect(runOperator(options(...writeFlags), h.deps)).rejects.toThrow(
      "SEASONS_FAILED",
    );
    expect(h.deps.emit).toHaveBeenCalledWith({
      season: 2025,
      outcome: "failed",
      error: "INVALID_REFRESH_RESULT",
    });
  },
);

test("dry run does not accept a published result", async () => {
  const h = harness({
    refresh: mock(async (args) => result(args, { outcome: "published" })),
  });
  await expect(runOperator(options(), h.deps)).rejects.toThrow(
    "SEASONS_FAILED",
  );
});

test("upstream-unchanged noop is success in both dry-run and write modes", async () => {
  for (const flags of [[], writeFlags]) {
    const h = harness({
      refresh: mock(async (args) =>
        result(args, {
          outcome: "noop",
          generation: "existing" as RefreshResult["generation"],
        }),
      ),
    });
    expect((await runOperator(options(...flags), h.deps)).complete).toBe(true);
    expect(h.session.refresh).toHaveBeenCalledTimes(1);
  }
});

test("progress is opt-in, data-only, persisted before/after work, with a truthful final state", async () => {
  const h = harness({
    refresh: mock(async (args) => ({
      ...result(args),
      cursorSecret: "synthetic-secret",
      extra: { token: "synthetic-secret" },
      estimate: { ...result(args).estimate, secret: "synthetic-secret" },
    })),
  });
  await runOperator(
    options(...writeFlags, "--progress-file", ".tmp/progress.json"),
    h.deps,
  );
  const snapshots = h.deps.saveProgress.mock.calls.map(([, p]) => p);
  expect(snapshots.map((p) => p.state)).toEqual([
    "running",
    "running",
    "running",
    "complete",
  ]);
  expect(snapshots[0].seasons).toEqual([]);
  expect(snapshots.slice(1).map((p) => p.seasons[0].outcome)).toEqual([
    "running",
    "published",
    "published",
  ]);
  expect(JSON.stringify([snapshots, h.deps.emit.mock.calls])).not.toContain(
    "synthetic-secret",
  );
  expect(snapshots[0]).toEqual({
    version: 1,
    deployment,
    mode: "write",
    from: 2025,
    to: 2025,
    retention: options().retention,
    startedAt: now,
    updatedAt: now,
    state: "running",
    seasons: [],
  });
});

test.each(["before", "after"])(
  "progress write failure %s refresh aborts without retry or a completion claim",
  async (when) => {
    const h = harness();
    let writes = 0;
    h.deps.saveProgress.mockImplementation(async () => {
      if (++writes === (when === "before" ? 1 : 3))
        throw new Error("synthetic-secret disk failure");
    });
    await expect(
      runOperator(
        options(
          ...writeFlags,
          "--to",
          "2026",
          "--continue-on-error",
          "--progress-file",
          ".tmp/progress.json",
        ),
        h.deps,
      ),
    ).rejects.toThrow(/^PROGRESS_WRITE_FAILED$/);
    expect(h.session.refresh).toHaveBeenCalledTimes(when === "before" ? 0 : 1);
    expect(JSON.stringify(h.deps.emit.mock.calls)).not.toContain(
      '"complete":true',
    );
  },
);

test("progress cannot silently disappear when a caller omits the persistence adapter", async () => {
  const h = harness();
  await expect(
    runOperator(options("--progress-file", ".tmp/progress.json"), {
      ...h.deps,
      saveProgress: undefined,
    }),
  ).rejects.toThrow("PROGRESS_WRITER_REQUIRED");
  expect(h.deps.connect).not.toHaveBeenCalled();
});

test("entry point help and removed flags require neither auth nor remote access", async () => {
  const h = harness();
  await main(["--help"], h.deps);
  expect(h.deps.emit).toHaveBeenCalledWith(HELP);
  await expect(main([...baseArgs, "--budget-check"], h.deps)).rejects.toThrow(
    "INVALID_ARGUMENTS",
  );
  expect(h.deps.connect).not.toHaveBeenCalled();
});

test("entry point propagates partial failure instead of silently succeeding", async () => {
  const h = harness({
    refresh: mock(async () => {
      throw new Error("synthetic-secret");
    }),
  });
  await expect(
    main(
      [...baseArgs, "--to", "2026", ...writeFlags, "--continue-on-error"],
      h.deps,
    ),
  ).rejects.toThrow("SEASONS_FAILED: 2025,2026");
  expect(h.session.refresh).toHaveBeenCalledTimes(2);
});
