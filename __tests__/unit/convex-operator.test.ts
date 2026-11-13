import { expect, mock, test } from "bun:test";
import * as c from "../../convex/compact";
import {
  DEFAULT_STORAGE_BUDGET,
  MAX_STORAGE_BUDGET,
  HARD_MAX_STORAGE_BUDGET,
  MiB,
  storageBudgetPolicy,
} from "../../scripts/convex/budgets";
import {
  DEFAULT_IO_POLICY,
  GB,
  MB,
  MAX_MONTHLY_IO_BYTES,
  reconcileUsageForAdmission,
  validatePolicy,
  validateUsageSnapshot,
  type AdmissionInput,
  type RefreshResult,
  type UsageSnapshot,
} from "../../scripts/convex/usage";
import {
  parseOperatorArgs,
  runOperator,
  type OperatorOptions,
  type OperatorSession,
} from "../../scripts/convex/operator";

const deployment = "synthetic-pelican-449";
const now = Date.UTC(2026, 10, 13, 12);
const baseArgs = ["--deployment", deployment, "--from", "2025"];
function options(...args: string[]): OperatorOptions {
  return parseOperatorArgs([...baseArgs, ...args], new Date(now))!;
}
function snapshot(gb = 0.1): UsageSnapshot {
  return {
    deployment,
    url: `https://${deployment}.convex.cloud`,
    requestedAt: now,
    fetchedAt: now,
    payload: {
      seedStatus: "complete",
      metrics: {
        databaseIoGb: {
          unit: "GB",
          usage: { current_day: 0.01, current_month: gb },
        },
      },
    },
    limits: { usageLimits: [] },
  };
}
function plan(overrides: Partial<RefreshResult> = {}): RefreshResult {
  return {
    season: 2025,
    generation: null,
    outcome: "planned",
    fingerprint: "synthetic-fingerprint",
    admitted: true,
    violations: [],
    playDetailRetained: true,
    estimate: {
      objects: 200,
      changedObjects: 180,
      reusedObjects: 20,
      removedObjects: 10,
      jsonBytes: 20 * MB,
      nativeIndexBytes: 61.2 * MB,
      writeBytes: 65.2 * MB,
      seasonPeakBytes: 65.2 * MB,
      globalPeakBytes: 65.2 * MB,
    },
    ...overrides,
  };
}
function input(overrides: Partial<AdmissionInput> = {}): AdmissionInput {
  const opts = options();
  return {
    ...opts,
    season: 2025,
    plan: plan(),
    usage: snapshot(),
    now,
    io: { ...DEFAULT_IO_POLICY, acknowledgeDeploymentOnly: true },
    ...overrides,
  };
}
function noop() {
  const p = plan();
  return plan({
    outcome: "noop",
    estimate: {
      ...p.estimate,
      writeBytes: 0,
      changedObjects: 0,
      removedObjects: 0,
      reusedObjects: 200,
    },
  });
}
function harness(overrides: Partial<OperatorSession> = {}) {
  const events: string[] = [];
  const session: OperatorSession = {
    deployment,
    type: "dev",
    url: `https://${deployment}.convex.cloud`,
    refresh: mock(async (args) => {
      events.push(args.dryRun ? `plan:${args.season}` : `write:${args.season}`);
      return plan({
        season: args.season,
        outcome: args.dryRun ? "planned" : "published",
      });
    }),
    readUsage: mock(async () => {
      events.push("usage");
      return snapshot();
    }),
    status: mock(async (season) => {
      events.push(`status:${season}`);
      return { root: "synthetic-root", globalBytes: 123 };
    }),
    ...overrides,
  };
  const deps = {
    connect: mock(async () => session),
    now: () => now,
    emit: mock<(value: unknown) => void>(() => {}),
  };
  return { session, deps, events };
}
const writeFlags = [
  "--write",
  "--confirm-deployment",
  deployment,
  "--acknowledge-deployment-only-usage",
  "--monthly-io-budget-mb",
  "700",
];

test("defaults plan one season, conservative ceilings and bounded retention", () => {
  const o = options();
  expect(o.mode).toBe("dry-run");
  expect(o.from).toBe(2025);
  expect(o.to).toBe(2025);
  expect(o.budget).toEqual(DEFAULT_STORAGE_BUDGET);
  expect(o.budget.seasonPeakBytes).toBeLessThanOrEqual(96 * MiB);
  expect(o.budget.globalPeakBytes).toBeLessThanOrEqual(384 * MiB);
  expect(o.budget.writeBytes).toBeLessThanOrEqual(64 * MiB);
  expect(c.violations(plan().estimate, o.budget)).toEqual([]);
  expect(o.retention).toEqual({ currentSeason: 2026, completedSeasons: 2 });
  expect(o.io).toEqual(DEFAULT_IO_POLICY);
  expect(
    parseOperatorArgs(baseArgs, new Date("2026-01-01"))?.retention
      .currentSeason,
  ).toBe(2025);
  expect(parseOperatorArgs(["--help"], new Date(now))).toBeNull();
});

test.each(
  [
    ["--write"],
    ["--write", "--confirm-deployment", "synthetic-otter-123"],
    ["--status", "--dry-run"],
    ["--write", "--budget-check"],
    ["--to", "2027"],
    ["--from", "1920", "--to", "2025"],
    ["--from", "NaN"],
    ["--from", "2025.5"],
    ["--season-budget-mib", "257"],
    ["--global-budget-mib", "385"],
    ["--global-budget-mib", "900"],
    ["--write-budget-mib", "Infinity"],
    ["--write-budget-mib", "-1"],
    ["--retention-completed-seasons", "6"],
    ["--retention-completed-seasons", "1.1"],
    ["--retention-current-season", "2201"],
    ["--monthly-io-budget-mb", "0"],
    ["--monthly-io-budget-mb", "900.000001"],
    ["--monthly-io-budget-mb", "1000"],
    ["--monthly-io-budget-mb", "1200"],
    ["--io-reserve-mb", "15"],
    ["--io-multiplier", "1"],
    ["--acknowledge-deployment-only-usage"],
    ["--deploy-key", "synthetic-secret"],
  ].map((args) => ({ args })),
)("unsafe or ambiguous CLI arguments are rejected: %j", ({ args }) => {
  expect(() => options(...args)).toThrow();
});

test("monthly I/O policy accepts 900 decimal MB and rejects even one byte more", () => {
  expect(MAX_MONTHLY_IO_BYTES).toBe(900_000_000);
  expect(options("--monthly-io-budget-mb", "900").io.monthlyBudgetBytes).toBe(
    MAX_MONTHLY_IO_BYTES,
  );
  const o = options();
  for (const delta of [-1, 0, 1]) {
    const check = () =>
      validatePolicy(o.budget, o.retention, {
        ...o.io,
        monthlyBudgetBytes: MAX_MONTHLY_IO_BYTES + delta,
      });
    if (delta <= 0) expect(check).not.toThrow();
    else expect(check).toThrow("INVALID_IO_POLICY");
  }
});

test("actual plus reserve must stay strictly below the 900 MB ceiling", () => {
  const base = input();
  const reserve = reconcileUsageForAdmission(base).estimatedIoReserveBytes;
  const floor = MAX_MONTHLY_IO_BYTES - reserve;
  for (const delta of [-1, 0, 1]) {
    const result = reconcileUsageForAdmission({
      ...base,
      io: { ...base.io, monthlyBudgetBytes: MAX_MONTHLY_IO_BYTES },
      reservedMonthlyFloorBytes: floor + delta,
    });
    expect(result.admitted).toBe(delta === -1);
  }
});

test.each(["seasonPeakBytes", "globalPeakBytes", "writeBytes"] as const)(
  "effective storage %s cap accepts equality and rejects cap+1 byte",
  (key) => {
    const o = options();
    const cap = MAX_STORAGE_BUDGET[key];
    expect(() =>
      validatePolicy({ ...o.budget, [key]: cap }, o.retention, o.io),
    ).not.toThrow();
    expect(() =>
      validatePolicy({ ...o.budget, [key]: cap + 1 }, o.retention, o.io),
    ).toThrow("INVALID_STORAGE_BUDGET");
    expect(cap).toBeLessThanOrEqual(HARD_MAX_STORAGE_BUDGET[key]);
  },
);

test("CLI global cap follows the stricter backend bound, never 900 MiB", () => {
  const cap = MAX_STORAGE_BUDGET.globalPeakBytes;
  expect(cap).toBeLessThanOrEqual(384 * MiB);
  expect(
    options("--global-budget-mib", String(cap / MiB)).budget.globalPeakBytes,
  ).toBe(cap);
  expect(() => options("--global-budget-mib", String((cap + 1) / MiB))).toThrow(
    "INVALID_STORAGE_BUDGET",
  );
});

test("backend MAX_BUDGET is honored for all three ceilings and defaults", () => {
  const max = {
    seasonPeakBytes: 80 * MiB,
    globalPeakBytes: 200 * MiB,
    writeBytes: 48 * MiB,
  };
  const result = storageBudgetPolicy({
    DEFAULT_BUDGET: { ...HARD_MAX_STORAGE_BUDGET },
    MAX_BUDGET: max,
  });
  expect(result.max).toEqual(max);
  expect(result.defaults).toEqual(max);
});

test("larger backend limits/defaults cannot lift the local hard cap or automatically increase ingestion defaults", () => {
  const large = {
    seasonPeakBytes: 900 * MiB,
    globalPeakBytes: 900 * MiB,
    writeBytes: 900 * MiB,
  };
  const result = storageBudgetPolicy({
    DEFAULT_BUDGET: large,
    MAX_BUDGET: large,
  });
  expect(result.max).toEqual(HARD_MAX_STORAGE_BUDGET);
  expect(result.defaults).toEqual({
    seasonPeakBytes: 96 * MiB,
    globalPeakBytes: 384 * MiB,
    writeBytes: 64 * MiB,
  });
});

test("legacy backend global limit and defaults are conservative fallbacks", () => {
  const defaults = {
    seasonPeakBytes: 192 * MB,
    globalPeakBytes: 350 * MB,
    writeBytes: 160 * MB,
  };
  for (const backend of [
    { DEFAULT_BUDGET: defaults },
    { DEFAULT_BUDGET: defaults, FREE_GLOBAL_BYTES: 350 * MB },
    {
      DEFAULT_BUDGET: defaults,
      MAX_BUDGET: { ...HARD_MAX_STORAGE_BUDGET },
      FREE_GLOBAL_BYTES: 350 * MB,
    },
  ]) {
    const result = storageBudgetPolicy(backend);
    expect(result.max.globalPeakBytes).toBe(350 * MB);
    expect(result.defaults.globalPeakBytes).toBe(350 * MB);
  }
});

test("direct operator callers cannot bypass the monthly cap or authorize remote work", async () => {
  const h = harness();
  const o = options(...writeFlags);
  await expect(
    runOperator(
      { ...o, io: { ...o.io, monthlyBudgetBytes: MAX_MONTHLY_IO_BYTES + 1 } },
      h.deps,
    ),
  ).rejects.toThrow("INVALID_IO_POLICY");
  expect(h.deps.connect).not.toHaveBeenCalled();
});

test("known monthly usage is independent of plan writeBytes; reserve covers the publication ceiling", () => {
  const admission = reconcileUsageForAdmission(input());
  expect(admission.admitted).toBe(true);
  expect(admission.actualMonthlyBytes).toBe(100 * MB);
  expect(admission.estimatedIoReserveBytes).toBe(
    4 * options().budget.writeBytes + 2 * 61.2 * MB + 16 * MB,
  );
  expect(admission.accountingScope).toBe("deployment-only");
  expect(admission.teamUsageVerified).toBe(false);
  const smallPlan = plan();
  smallPlan.estimate.writeBytes = MB;
  expect(
    reconcileUsageForAdmission(input({ plan: smallPlan }))
      .estimatedIoReserveBytes,
  ).toBeGreaterThanOrEqual(admission.estimatedIoReserveBytes);
});

test("the supplied 0.318 GB failed-trial usage is not erased by a cheaper new plan", () => {
  const admission = reconcileUsageForAdmission(
    input({ usage: snapshot(0.318) }),
  );
  expect(admission.actualMonthlyBytes).toBe(318 * MB);
  expect(admission.projectedMonthlyBytes).toBeGreaterThan(700 * MB);
  expect(admission.violations).toContain("MONTHLY_DATABASE_IO_BUDGET");
});

test("team accounting defaults fail closed even with complete deployment counters", () => {
  const admission = reconcileUsageForAdmission(
    input({ io: DEFAULT_IO_POLICY }),
  );
  expect(admission.admitted).toBe(false);
  expect(admission.violations).toEqual(["TEAM_USAGE_UNVERIFIED"]);
});

test("exact budget equality and one byte above are rejected; one byte headroom is accepted", () => {
  const base = input();
  const total = reconcileUsageForAdmission(base).projectedMonthlyBytes!;
  for (const delta of [-1, 0, 1]) {
    const result = reconcileUsageForAdmission({
      ...base,
      io: { ...base.io, monthlyBudgetBytes: total + delta },
    });
    expect(result.admitted).toBe(delta === 1);
  }
});

test.each(["partial", "pending", "failed", "unknown", undefined])(
  "seedStatus %s cannot authorize writes, even with huge headroom",
  (seedStatus) => {
    const usage = snapshot();
    usage.payload = { ...(usage.payload as object), seedStatus };
    const admission = reconcileUsageForAdmission(input({ usage }));
    expect(admission.admitted).toBe(false);
    expect(admission.violations).toContain("USAGE_INCOMPLETE");
    expect(admission.actualMonthlyBytes).toBeNull();
  },
);

test("counterSeedStatus partial cannot be waved through by complete seedStatus", () => {
  const usage = snapshot();
  usage.payload = {
    ...(usage.payload as object),
    counterSeedStatus: "partial",
  };
  expect(() => validateUsageSnapshot(usage, deployment, now)).toThrow(
    "USAGE_INCOMPLETE",
  );
});

test.each([
  null,
  {},
  { unit: "MB", usage: { current_month: 0.1, current_day: 0 } },
  { unit: "GB", usage: { current_month: null, current_day: 0 } },
  { unit: "GB", usage: { current_month: -1, current_day: 0 } },
  { unit: "GB", usage: { current_month: Infinity, current_day: 0 } },
  { unit: "GB", usage: { current_month: "0.1", current_day: 0 } },
  { unit: "GB", usage: { current_month: 0.1, current_day: 0.2 } },
])("missing/unknown actual database I/O fails closed: %j", (metric) => {
  const usage = snapshot();
  usage.payload = { seedStatus: "complete", metrics: { databaseIoGb: metric } };
  expect(reconcileUsageForAdmission(input({ usage })).admitted).toBe(false);
});

test.each([
  { deployment: "synthetic-otter-123" },
  { url: "https://synthetic-otter-123.convex.cloud" },
  { url: `https://${deployment}.convex.cloud/` },
  { requestedAt: now - 60_001 },
  { fetchedAt: now + 1 },
  { requestedAt: NaN },
])("wrong deployment or stale snapshot fails closed: %j", (change) => {
  expect(
    reconcileUsageForAdmission(input({ usage: { ...snapshot(), ...change } }))
      .admitted,
  ).toBe(false);
});

test("current-month counters must not span a calendar rollover", () => {
  const time = Date.UTC(2026, 11, 1);
  expect(() =>
    validateUsageSnapshot(
      { ...snapshot(), requestedAt: time - 1, fetchedAt: time },
      deployment,
      time,
    ),
  ).toThrow("USAGE_STALE");
});

test("real enabled deployment monthly warning/disable limits constrain the local ceiling", () => {
  const usage = snapshot();
  usage.limits = {
    usageLimits: [
      {
        metric: "databaseIoGb",
        window: "month",
        limitType: "disable",
        limit: 0.4,
        enabled: true,
      },
      {
        metric: "databaseIoGb",
        window: "month",
        limitType: "warning",
        limit: 0.3,
        enabled: true,
      },
      {
        metric: "databaseIoGb",
        window: "month",
        limitType: "disable",
        limit: 0.01,
        enabled: false,
      },
    ],
  };
  const result = reconcileUsageForAdmission(input({ usage }));
  expect(result.effectiveMonthlyBudgetBytes).toBe(0.3 * GB);
  expect(result.admitted).toBe(false);
});

test.each([
  null,
  {},
  { usageLimits: [null] },
  {
    usageLimits: [{ metric: "databaseIoGb", enabled: true, window: "unknown" }],
  },
])("unknown limit configuration fails closed: %j", (limits) => {
  expect(
    reconcileUsageForAdmission(input({ usage: { ...snapshot(), limits } }))
      .admitted,
  ).toBe(false);
});

test("reserve ledger uses max(actual, previous reserved floor), never treats reserves as measured", () => {
  const a = reconcileUsageForAdmission(input());
  const b = reconcileUsageForAdmission(
    input({ reservedMonthlyFloorBytes: a.projectedMonthlyBytes! }),
  );
  expect(b.actualMonthlyBytes).toBe(a.actualMonthlyBytes);
  expect(b.reconciledMonthlyBytes).toBe(a.projectedMonthlyBytes);
  expect(b.admitted).toBe(false);
  const c = reconcileUsageForAdmission(
    input({ usage: snapshot(0.6), reservedMonthlyFloorBytes: 200 * MB }),
  );
  expect(c.reconciledMonthlyBytes).toBe(600 * MB);
});

test("noop has zero publication reserve, but unknown usage still fails and forged noop cannot pass", () => {
  const result = reconcileUsageForAdmission(
    input({ plan: noop(), io: DEFAULT_IO_POLICY }),
  );
  expect(result.admitted).toBe(true);
  expect(result.estimatedIoReserveBytes).toBe(0);
  expect(
    reconcileUsageForAdmission(input({ plan: noop(), usage: null })).admitted,
  ).toBe(false);
  expect(
    reconcileUsageForAdmission(input({ plan: plan({ outcome: "noop" }) }))
      .violations,
  ).toContain("INVALID_NOOP");
});

test.each([
  { season: 2024 },
  { outcome: "published" as const },
  { admitted: false },
  { violations: ["writeBytes"] as string[] },
  { playDetailRetained: false },
])("rejected/mismatched plan cannot write: %j", (change) => {
  expect(
    reconcileUsageForAdmission(input({ plan: plan(change) })).admitted,
  ).toBe(false);
});

test("retention pruning is not noop or negative I/O credit", () => {
  const p = plan({ playDetailRetained: false });
  p.estimate.removedObjects = 200;
  const result = reconcileUsageForAdmission(
    input({ plan: p, retention: { currentSeason: 2026, completedSeasons: 0 } }),
  );
  expect(result.admitted).toBe(true);
  expect(result.estimatedIoReserveBytes).toBeGreaterThan(0);
  expect(reconcileUsageForAdmission(input({ plan: p })).violations).toContain(
    "PLAN_RETENTION_MISMATCH",
  );
});

test.each(["seasonPeakBytes", "globalPeakBytes", "writeBytes"] as const)(
  "backend %s ceilings are checked independently",
  (key) => {
    const p = plan();
    p.estimate[key] = options().budget[key] + 1;
    expect(reconcileUsageForAdmission(input({ plan: p })).admitted).toBe(false);
  },
);

test("status is read-only; does not emit latest backend errors", async () => {
  const h = harness({
    status: mock(async () => ({
      root: "root",
      globalBytes: 42,
      latest: { error: "synthetic-secret" },
    })),
  });
  await runOperator(options("--status"), h.deps);
  expect(h.session.refresh).not.toHaveBeenCalled();
  expect(h.session.readUsage).not.toHaveBeenCalled();
  expect(JSON.stringify(h.deps.emit.mock.calls)).not.toContain(
    "synthetic-secret",
  );
});

test("default dry run never fetches credentials except through injected connect and never publishes", async () => {
  const h = harness();
  await runOperator(options(), h.deps);
  expect(h.events).toEqual(["plan:2025"]);
  expect(h.session.refresh).toHaveBeenCalledWith({
    season: 2025,
    dryRun: true,
    budget: options().budget,
    retention: options().retention,
  });
});

test("budget-check is available without write/prod confirmations and never publishes", async () => {
  const h = harness({ type: "prod" });
  await runOperator(
    options(
      "--budget-check",
      "--acknowledge-deployment-only-usage",
      "--monthly-io-budget-mb",
      "700",
    ),
    h.deps,
  );
  expect(h.events).toEqual(["plan:2025", "usage"]);
});

test("write confirmation is checked before auth; production confirmation before any query/action", async () => {
  const h = harness({ type: "prod" });
  await expect(
    runOperator({ ...options(), mode: "write" }, h.deps),
  ).rejects.toThrow("WRITE_REQUIRES");
  expect(h.deps.connect).not.toHaveBeenCalled();
  await expect(runOperator(options(...writeFlags), h.deps)).rejects.toThrow(
    "PRODUCTION_WRITE",
  );
  expect(h.session.refresh).not.toHaveBeenCalled();
  expect(h.session.readUsage).not.toHaveBeenCalled();
});

test("verified-target mismatch stops before any query/action", async () => {
  const h = harness({ deployment: "synthetic-otter-123" });
  await expect(runOperator(options(...writeFlags), h.deps)).rejects.toThrow(
    "TARGET_MISMATCH",
  );
  expect(h.session.refresh).not.toHaveBeenCalled();
});

test("fresh usage gate precedes publication; budget and retention options are identical", async () => {
  const h = harness({ type: "prod" });
  const opts = options(
    ...writeFlags,
    "--confirm-production-write",
    deployment,
    "--io-multiplier",
    "2",
    "--retention-completed-seasons",
    "1",
  );
  await runOperator(opts, h.deps);
  expect(h.events).toEqual(["plan:2025", "usage", "write:2025"]);
  expect(h.session.refresh).toHaveBeenLastCalledWith({
    season: 2025,
    dryRun: false,
    budget: opts.budget,
    retention: opts.retention,
  });
});

test.each([
  "unavailable",
  "partial",
  "over-budget",
  "wrong-deployment",
  "stale",
  "unknown-team",
])(
  "%s gate stops before mutation and never attempts later seasons",
  async (scenario) => {
    const usage = snapshot(scenario === "over-budget" ? 0.69 : 0.1);
    if (scenario === "partial")
      usage.payload = { ...(usage.payload as object), seedStatus: "partial" };
    if (scenario === "wrong-deployment")
      usage.deployment = "synthetic-otter-123";
    if (scenario === "stale") usage.requestedAt -= 60_001;
    const h = harness({
      readUsage: mock(async () => {
        if (scenario === "unavailable") throw new Error("synthetic-secret");
        return usage;
      }),
    });
    const opts = options(...writeFlags, "--to", "2026");
    if (scenario === "unknown-team") opts.io.acknowledgeDeploymentOnly = false;
    await expect(runOperator(opts, h.deps)).rejects.toThrow(
      "ADMISSION_REJECTED",
    );
    expect(h.events).toEqual(["plan:2025"]);
    expect(JSON.stringify(h.deps.emit.mock.calls)).not.toContain(
      "synthetic-secret",
    );
  },
);

test("noop never invokes the mutating action", async () => {
  const refresh = mock<OperatorSession["refresh"]>(async () => noop());
  const h = harness({ refresh });
  await runOperator(options(...writeFlags), h.deps);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(refresh.mock.calls[0]).toEqual([
    {
      season: 2025,
      dryRun: true,
      budget: options().budget,
      retention: options().retention,
    },
  ]);
});

test("sequential range rechecks fresh actual usage and stops when reserved headroom is consumed", async () => {
  const h = harness();
  await expect(
    runOperator(options(...writeFlags, "--to", "2026"), h.deps),
  ).rejects.toThrow("ADMISSION_REJECTED");
  expect(h.events).toEqual([
    "plan:2025",
    "usage",
    "write:2025",
    "plan:2026",
    "usage",
  ]);
});

test("range budget-check reserves the combined cost without publishing", async () => {
  const h = harness();
  await expect(
    runOperator(
      options(
        "--budget-check",
        "--to",
        "2026",
        "--acknowledge-deployment-only-usage",
        "--monthly-io-budget-mb",
        "700",
      ),
      h.deps,
    ),
  ).rejects.toThrow("ADMISSION_REJECTED");
  expect(h.events).toEqual(["plan:2025", "usage", "plan:2026", "usage"]);
});

test("explicit range with sufficient operator budget publishes in strict sequence", async () => {
  const h = harness();
  await runOperator(
    options(
      ...writeFlags,
      "--to",
      "2026",
      "--monthly-io-budget-mb",
      "900",
      "--io-multiplier",
      "2",
    ),
    h.deps,
  );
  expect(h.events).toEqual([
    "plan:2025",
    "usage",
    "write:2025",
    "plan:2026",
    "usage",
    "write:2026",
  ]);
});

test("backend plan rejection exposes the plan but stops before usage and publication", async () => {
  const h = harness({
    refresh: mock(async () =>
      plan({ admitted: false, violations: ["globalPeakBytes"] }),
    ),
  });
  await expect(
    runOperator(options(...writeFlags, "--to", "2026"), h.deps),
  ).rejects.toThrow("PLAN_REJECTED");
  expect(h.session.refresh).toHaveBeenCalledTimes(1);
  expect(h.session.readUsage).not.toHaveBeenCalled();
  expect(JSON.stringify(h.deps.emit.mock.calls)).toContain("globalPeakBytes");
});

test("fresh actual usage above the reserve ledger is used before the next write", async () => {
  const readUsage = mock(async () => snapshot());
  readUsage
    .mockResolvedValueOnce(snapshot())
    .mockResolvedValueOnce(snapshot(0.8));
  const h = harness({ readUsage });
  await expect(
    runOperator(
      options(
        ...writeFlags,
        "--to",
        "2026",
        "--monthly-io-budget-mb",
        "900",
        "--io-multiplier",
        "2",
      ),
      h.deps,
    ),
  ).rejects.toThrow("ADMISSION_REJECTED");
  expect(h.events).toEqual(["plan:2025", "write:2025", "plan:2026"]);
  expect(readUsage).toHaveBeenCalledTimes(2);
});

test("direct callers cannot bypass range bounds", async () => {
  const h = harness();
  await expect(
    runOperator({ ...options(), from: 1920, to: 2026 }, h.deps),
  ).rejects.toThrow("INVALID_OPERATOR_TARGET_OR_RANGE");
  expect(h.deps.connect).not.toHaveBeenCalled();
});

test("publication failure stops range; raw error is not exposed and nothing is retried", async () => {
  const h = harness({
    refresh: mock(async (args) => {
      if (!args.dryRun)
        throw new Error("synthetic-secret remote failure after partial writes");
      return plan({ season: args.season });
    }),
  });
  await expect(
    runOperator(options(...writeFlags, "--to", "2026"), h.deps),
  ).rejects.toThrow(
    /^PUBLICATION_FAILED: stop; inspect fresh usage before any retry$/,
  );
  expect(h.session.refresh).toHaveBeenCalledTimes(2);
});
