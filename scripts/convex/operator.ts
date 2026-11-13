import { parseArgs } from "node:util";
import type { Budget, Retention } from "../../convex/compact";
import { DEFAULT_STORAGE_BUDGET, MAX_STORAGE_BUDGET, MiB } from "./budgets";
import {
  DEFAULT_IO_POLICY,
  MB,
  OperatorError,
  reconcileUsageForAdmission,
  validatePolicy,
  type IoPolicy,
  type RefreshResult,
  type UsageSnapshot,
} from "./usage";

export const HELP = `Usage: data:refresh --deployment <exact-name> --from <year> [--to <year>] [mode]
Modes (exclusive): --dry-run (default), --budget-check, --status, --write
  --dry-run: backend plan only, no publication; still consumes reads/compute.
  --budget-check: plan + fresh usage/limits; read-only, no write confirmation.
  --status: read native status only, no plan or writes.
  --write --confirm-deployment <name>: plan, usage admission, then publish.
  Production also requires --confirm-production-write <name>.
Ranges require explicit --to; max 5 seasons, sequential, stop on any rejection/failure.
Storage planning ceilings (MiB; NOT measured storage or billing):
  --season-budget-mib <n>  default ${DEFAULT_STORAGE_BUDGET.seasonPeakBytes / MiB}, max ${MAX_STORAGE_BUDGET.seasonPeakBytes / MiB}
  --global-budget-mib <n>  default ${DEFAULT_STORAGE_BUDGET.globalPeakBytes / MiB}, max ${MAX_STORAGE_BUDGET.globalPeakBytes / MiB}
  --write-budget-mib <n>   default ${DEFAULT_STORAGE_BUDGET.writeBytes / MiB}, max ${MAX_STORAGE_BUDGET.writeBytes / MiB}
  Backend limits may tighten these ceilings; global never exceeds 384 MiB.
Retention (forwarded unchanged to BOTH plan and publish):
  --retention-current-season <year>  default current NFL season (Jan/Feb: prior year)
  --retention-completed-seasons <n>  default 2, range 0..5
Monthly database I/O guard (decimal MB, deployment current calendar month):
  --monthly-io-budget-mb <n>  default 700, max 900; operator ceiling, NOT plan allowance
  --io-multiplier <2|4>       default 4
  --io-reserve-mb <n>        default/minimum 16; extra read/telemetry-lag margin
  Reserve = multiplier * write ceiling + 2 * max(native index estimate, existing
  season bytes estimate) + margin. Reserve is NOT actual billed usage or a bound.
Incomplete/unknown/stale counters always fail; no partial-counter bypass.
The installed CLI endpoint is deployment-only. Team admission FAILS CLOSED by
 default. --acknowledge-deployment-only-usage PLUS an explicit --monthly-io-budget-mb
 enables a narrower deployment guard, NOT verification of shared team headroom.
Check ALL team deployments/projects, allowances and traffic independently. No free
usage guarantee. Serialize operators: telemetry can lag; publication re-plans.
No limit/plan changes, deploys, retries, background jobs, or automatic full backfill.
--help prints this text without authentication or remote access.`;

export type OperatorOptions = {
  deployment: string;
  from: number;
  to: number;
  mode: "dry-run" | "budget-check" | "status" | "write";
  confirmDeployment?: string;
  confirmProductionWrite?: string;
  budget: Budget;
  retention: Retention;
  io: IoPolicy;
};
function numberOption(raw: string | undefined, fallback: number, scale = 1) {
  if (raw === undefined) return fallback;
  if (!/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(raw))
    throw new OperatorError("INVALID_NUMERIC_OPTION");
  const result = Number(raw) * scale;
  if (!Number.isSafeInteger(result))
    throw new OperatorError("INVALID_NUMERIC_OPTION");
  return result;
}
export function parseOperatorArgs(
  args: string[],
  now = new Date(),
): OperatorOptions | null {
  let values;
  try {
    ({ values } = parseArgs({
      args,
      allowPositionals: false,
      options: {
        deployment: { type: "string" },
        from: { type: "string" },
        to: { type: "string" },
        "confirm-deployment": { type: "string" },
        "confirm-production-write": { type: "string" },
        status: { type: "boolean" },
        "dry-run": { type: "boolean" },
        "budget-check": { type: "boolean" },
        write: { type: "boolean" },
        help: { type: "boolean" },
        "season-budget-mib": { type: "string" },
        "global-budget-mib": { type: "string" },
        "write-budget-mib": { type: "string" },
        "retention-current-season": { type: "string" },
        "retention-completed-seasons": { type: "string" },
        "monthly-io-budget-mb": { type: "string" },
        "io-multiplier": { type: "string" },
        "io-reserve-mb": { type: "string" },
        "acknowledge-deployment-only-usage": { type: "boolean" },
      },
    }));
  } catch {
    throw new OperatorError("INVALID_ARGUMENTS: use --help");
  }
  if (values.help) return null;
  const modes = (
    ["status", "dry-run", "budget-check", "write"] as const
  ).filter((mode) => values[mode]);
  if (modes.length > 1) throw new OperatorError("MODES_ARE_EXCLUSIVE");
  const mode = modes[0] ?? "dry-run";
  const from = numberOption(values.from, NaN);
  const to = numberOption(values.to, from);
  if (!values.deployment || !/^[a-z]+-[a-z]+-\d+$/.test(values.deployment))
    throw new OperatorError("EXPLICIT_DEPLOYMENT_REQUIRED");
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < 1920 ||
    to > now.getUTCFullYear() ||
    from > to ||
    to - from >= 5
  )
    throw new OperatorError(
      "EXPLICIT_SEASON_RANGE_REQUIRED: --from and optional --to; max 5 seasons",
    );
  const budget: Budget = {
    seasonPeakBytes: numberOption(
      values["season-budget-mib"],
      DEFAULT_STORAGE_BUDGET.seasonPeakBytes,
      MiB,
    ),
    globalPeakBytes: numberOption(
      values["global-budget-mib"],
      DEFAULT_STORAGE_BUDGET.globalPeakBytes,
      MiB,
    ),
    writeBytes: numberOption(
      values["write-budget-mib"],
      DEFAULT_STORAGE_BUDGET.writeBytes,
      MiB,
    ),
  };
  const retention: Retention = {
    currentSeason: numberOption(
      values["retention-current-season"],
      now.getUTCFullYear() - (now.getUTCMonth() < 2 ? 1 : 0),
    ),
    completedSeasons: numberOption(values["retention-completed-seasons"], 2),
  };
  const io: IoPolicy = {
    monthlyBudgetBytes: numberOption(
      values["monthly-io-budget-mb"],
      DEFAULT_IO_POLICY.monthlyBudgetBytes,
      MB,
    ),
    multiplier: numberOption(
      values["io-multiplier"],
      DEFAULT_IO_POLICY.multiplier,
    ) as 2 | 4,
    reserveBytes: numberOption(
      values["io-reserve-mb"],
      DEFAULT_IO_POLICY.reserveBytes,
      MB,
    ),
    acknowledgeDeploymentOnly:
      values["acknowledge-deployment-only-usage"] ?? false,
  };
  validatePolicy(budget, retention, io);
  if (
    io.acknowledgeDeploymentOnly &&
    values["monthly-io-budget-mb"] === undefined
  )
    throw new OperatorError(
      "DEPLOYMENT_ONLY_GUARD_REQUIRES_EXPLICIT_IO_BUDGET",
    );
  if (mode === "write" && values["confirm-deployment"] !== values.deployment)
    throw new OperatorError("WRITE_REQUIRES_MATCHING_CONFIRM_DEPLOYMENT");
  return {
    deployment: values.deployment,
    from,
    to,
    mode,
    budget,
    retention,
    io,
    confirmDeployment: values["confirm-deployment"],
    confirmProductionWrite: values["confirm-production-write"],
  };
}

export type RefreshArgs = {
  season: number;
  dryRun: boolean;
  budget: Budget;
  retention: Retention;
};
export type OperatorSession = {
  deployment: string;
  url: string;
  type: string;
  refresh(args: RefreshArgs): Promise<RefreshResult>;
  status(season: number): Promise<unknown>;
  readUsage(): Promise<UsageSnapshot>;
};
export type OperatorDependencies = {
  connect(deployment: string): Promise<OperatorSession>;
  now(): number;
  emit(value: unknown): void;
};
async function remote<T>(code: string, action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch {
    throw new OperatorError(code);
  } // Do not print raw server/auth/transport errors.
}

/** Injectable orchestration: tests cannot fall through to credentials/network. */
export async function runOperator(
  options: OperatorOptions,
  deps: OperatorDependencies,
) {
  validatePolicy(options.budget, options.retention, options.io);
  if (
    !/^[a-z]+-[a-z]+-\d+$/.test(options.deployment) ||
    !["dry-run", "budget-check", "status", "write"].includes(options.mode) ||
    !Number.isInteger(options.from) ||
    !Number.isInteger(options.to) ||
    options.from < 1920 ||
    options.to > new Date(deps.now()).getUTCFullYear() ||
    options.to < options.from ||
    options.to - options.from >= 5
  )
    throw new OperatorError("INVALID_OPERATOR_TARGET_OR_RANGE");
  if (
    options.mode === "write" &&
    options.confirmDeployment !== options.deployment
  )
    throw new OperatorError("WRITE_REQUIRES_MATCHING_CONFIRM_DEPLOYMENT");
  const session = await remote("AUTHORIZATION_FAILED", () =>
    deps.connect(options.deployment),
  );
  if (
    session.deployment !== options.deployment ||
    session.url !== `https://${options.deployment}.convex.cloud` ||
    (session.type !== "prod" && session.type !== "dev")
  )
    throw new OperatorError("TARGET_MISMATCH");
  if (
    options.mode === "write" &&
    session.type === "prod" &&
    options.confirmProductionWrite !== options.deployment
  )
    throw new OperatorError("PRODUCTION_WRITE_REQUIRES_MATCHING_CONFIRMATION");
  deps.emit({
    target: `${session.type}:${session.deployment}`,
    mode: options.mode,
    seasons: [options.from, options.to],
    budget: options.budget,
    retention: options.retention,
    io: options.io,
  });
  let reservedMonthlyFloorBytes = 0;
  for (let season = options.from; season <= options.to; season++) {
    if (options.mode === "status") {
      const raw = await remote("STATUS_READ_FAILED", () =>
        session.status(season),
      );
      // `latest` may contain raw backend error text. Only emit accounting fields.
      const status = raw as Record<string, unknown>;
      deps.emit({
        season,
        status: Object.fromEntries(
          [
            "active",
            "root",
            "fingerprint",
            "storedBytes",
            "globalBytes",
            "pending",
          ].map((key) => [key, status[key]]),
        ),
      });
      continue;
    }
    const args: RefreshArgs = {
      season,
      dryRun: true,
      budget: options.budget,
      retention: options.retention,
    };
    const plan = await remote("PLAN_FAILED", () => session.refresh(args));
    // Validate the plan independently even in plan-only mode. Missing usage/team
    // evidence is expected here, but never waive plan/budget/retention violations.
    const validation = reconcileUsageForAdmission({
      ...options,
      season,
      plan,
      now: deps.now(),
      usage: null,
    });
    deps.emit({ season, plan });
    const planViolations = validation.violations.filter(
      (v) => v !== "USAGE_UNAVAILABLE" && v !== "TEAM_USAGE_UNVERIFIED",
    );
    if (planViolations.length) {
      deps.emit({ season, planViolations });
      throw new OperatorError("PLAN_REJECTED");
    }
    if (options.mode === "dry-run") continue;
    let usage: UsageSnapshot | null;
    try {
      usage = await session.readUsage();
    } catch {
      usage = null;
    }
    const admission = reconcileUsageForAdmission({
      ...options,
      season,
      plan,
      usage,
      now: deps.now(),
      reservedMonthlyFloorBytes,
    });
    deps.emit({ season, admission });
    if (!admission.admitted) throw new OperatorError("ADMISSION_REJECTED");
    if (plan.outcome === "noop") continue;
    if (options.mode === "budget-check") {
      // Range checks simulate sequential reservations too; individually fitting
      // seasons must not be presented as an affordable combined range.
      reservedMonthlyFloorBytes = admission.projectedMonthlyBytes!;
      continue;
    }
    // No retry: a failure can already have spent I/O. Future seasons must stop.
    const result = await remote(
      "PUBLICATION_FAILED: stop; inspect fresh usage before any retry",
      () => session.refresh({ ...args, dryRun: false }),
    );
    if (
      result.season !== season ||
      !result.admitted ||
      result.violations.length ||
      (result.outcome !== "published" && result.outcome !== "noop")
    )
      throw new OperatorError("PUBLICATION_REJECTED");
    // Do not release the reserve on a publish-time noop: it still did reads, and
    // reported usage can lag. This is local reservation accounting, not billing.
    reservedMonthlyFloorBytes = admission.projectedMonthlyBytes!;
    deps.emit({ season, result });
  }
}
