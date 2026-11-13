/** Operator admission, not billing or a guarantee of free usage. All units here
 * are bytes; Convex databaseIoGb is reported in decimal GB. No I/O in this file.
 * Endpoint/shape evidence: convex@1.49.0 src/cli/lib/usageLimits.ts and
 * src/cli/usageLimits.ts. Never infer monthly usage from application storage.
 */
import type { Infer } from "convex/values";
import type { Budget, Retention, refreshResult } from "../../convex/compact";
import { MAX_STORAGE_BUDGET } from "./budgets";

export type RefreshResult = Infer<typeof refreshResult>;
export const MB = 1_000_000;
export const GB = 1_000_000_000;
// Operator ceiling below 1 GB, not evidence of an included/shared allowance.
export const MAX_MONTHLY_IO_BYTES = 900 * MB;
export const MAX_USAGE_AGE_MS = 60_000;
export const DEFAULT_IO_POLICY = {
  monthlyBudgetBytes: 700 * MB,
  multiplier: 4 as 2 | 4,
  reserveBytes: 16 * MB,
  acknowledgeDeploymentOnly: false,
};
export type IoPolicy = typeof DEFAULT_IO_POLICY;
export type UsageSnapshot = {
  deployment: string;
  url: string;
  requestedAt: number;
  fetchedAt: number;
  payload: unknown;
  limits: unknown;
};
export type ValidatedUsage = {
  actualMonthlyBytes: number;
  monthlyLimitBytes: number | null;
  seedStatus: "complete";
};
export class OperatorError extends Error {}
function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
const nonnegative = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n) && n >= 0;
const byteCount = (n: unknown): n is number =>
  nonnegative(n) && Number.isSafeInteger(n);
const month = (time: number) => new Date(time).toISOString().slice(0, 7);

/** Reject unknown shapes, incomplete historical counters, stale/month-rollover
 * responses and mismatched targets. `counterSeedStatus` is NOT an alternative
 * acceptance schema: if supplied, it must not contradict CLI `seedStatus`.
 */
export function validateUsageSnapshot(
  snapshot: UsageSnapshot | null,
  deployment: string,
  now: number,
): ValidatedUsage {
  if (!snapshot) throw new OperatorError("USAGE_UNAVAILABLE");
  if (
    !/^[a-z]+-[a-z]+-\d+$/.test(deployment) ||
    snapshot.deployment !== deployment ||
    snapshot.url !== `https://${deployment}.convex.cloud`
  )
    throw new OperatorError("USAGE_WRONG_DEPLOYMENT");
  if (
    !byteCount(now) ||
    !byteCount(snapshot.requestedAt) ||
    !byteCount(snapshot.fetchedAt) ||
    snapshot.fetchedAt < snapshot.requestedAt ||
    snapshot.fetchedAt > now ||
    now - snapshot.requestedAt > MAX_USAGE_AGE_MS ||
    month(snapshot.requestedAt) !== month(now)
  )
    throw new OperatorError("USAGE_STALE");
  const payload = record(snapshot.payload);
  if (
    payload?.seedStatus !== "complete" ||
    (payload.counterSeedStatus !== undefined &&
      payload.counterSeedStatus !== "complete")
  )
    throw new OperatorError("USAGE_INCOMPLETE");
  const metric = record(record(payload.metrics)?.databaseIoGb);
  const usage = record(metric?.usage);
  if (
    metric?.unit !== "GB" ||
    !nonnegative(usage?.current_month) ||
    !nonnegative(usage?.current_day) ||
    usage.current_day > usage.current_month
  )
    throw new OperatorError("USAGE_UNKNOWN_DATABASE_IO");
  const actualMonthlyBytes = Math.ceil(usage.current_month * GB);
  if (!byteCount(actualMonthlyBytes))
    throw new OperatorError("USAGE_UNKNOWN_DATABASE_IO");
  const limits = record(snapshot.limits)?.usageLimits;
  if (!Array.isArray(limits))
    throw new OperatorError("USAGE_LIMITS_UNAVAILABLE");
  let monthlyLimitBytes: number | null = null;
  for (const raw of limits) {
    const limit = record(raw);
    if (
      !limit ||
      typeof limit.metric !== "string" ||
      typeof limit.enabled !== "boolean"
    )
      throw new OperatorError("USAGE_LIMITS_UNKNOWN");
    if (limit.metric !== "databaseIoGb" || !limit.enabled) continue;
    if (
      (limit.window !== "day" && limit.window !== "month") ||
      (limit.limitType !== "warning" && limit.limitType !== "disable") ||
      !nonnegative(limit.limit) ||
      !byteCount(Math.floor(limit.limit * GB))
    )
      throw new OperatorError("USAGE_LIMITS_UNKNOWN");
    // Both warning and disable limits constrain the local monthly gate. Never
    // create/update limits or interpret an absent limit as an included allowance.
    if (limit.window === "month")
      monthlyLimitBytes = Math.min(
        monthlyLimitBytes ?? Infinity,
        Math.floor(limit.limit * GB),
      );
  }
  return { actualMonthlyBytes, monthlyLimitBytes, seedStatus: "complete" };
}

export type AdmissionInput = {
  deployment: string;
  season: number;
  plan: RefreshResult;
  budget: Budget;
  retention: Retention;
  io: IoPolicy;
  usage: UsageSnapshot | null;
  now: number;
  /** Reserve ledger for this invocation only; not an actual billing measurement. */
  reservedMonthlyFloorBytes?: number;
};
export type AdmissionResult = {
  admitted: boolean;
  violations: string[];
  accountingScope: "deployment-only";
  teamUsageVerified: false;
  actualMonthlyBytes: number | null;
  reconciledMonthlyBytes: number | null;
  estimatedIoReserveBytes: number;
  projectedMonthlyBytes: number | null;
  effectiveMonthlyBudgetBytes: number;
  seedStatus: "complete" | "unknown-or-incomplete";
  operatorNotice: string;
};

export function validatePolicy(
  budget: Budget,
  retention: Retention,
  io: IoPolicy,
) {
  if (
    !byteCount(budget.seasonPeakBytes) ||
    !byteCount(budget.globalPeakBytes) ||
    !byteCount(budget.writeBytes) ||
    budget.seasonPeakBytes > MAX_STORAGE_BUDGET.seasonPeakBytes ||
    budget.globalPeakBytes > MAX_STORAGE_BUDGET.globalPeakBytes ||
    budget.writeBytes > MAX_STORAGE_BUDGET.writeBytes
  )
    throw new OperatorError("INVALID_STORAGE_BUDGET");
  if (
    !Number.isInteger(retention.currentSeason) ||
    retention.currentSeason < 1920 ||
    retention.currentSeason > 2200 ||
    !Number.isInteger(retention.completedSeasons) ||
    retention.completedSeasons < 0 ||
    retention.completedSeasons > 5
  )
    throw new OperatorError("INVALID_RETENTION");
  if (
    !byteCount(io.monthlyBudgetBytes) ||
    io.monthlyBudgetBytes <= 0 ||
    io.monthlyBudgetBytes > MAX_MONTHLY_IO_BYTES ||
    !byteCount(io.reserveBytes) ||
    io.reserveBytes < 16 * MB ||
    (io.multiplier !== 2 && io.multiplier !== 4) ||
    typeof io.acknowledgeDeploymentOnly !== "boolean"
  )
    throw new OperatorError("INVALID_IO_POLICY");
}

/** Fail-closed reconciliation for parent/operator callers. The installed CLI's
 * usage endpoint is DEPLOYMENT scoped, not a team aggregate. By default writes
 * are refused. A deliberate deployment-only acknowledgement is NOT evidence of
 * team headroom: the operator must independently check every team's project and
 * deployment, shared allowances, billing period, traffic and concurrent jobs.
 *
 * The backend re-fetches/replans on publish (no expected-fingerprint argument).
 * Reserve against the full permitted writeBytes, not merely the earlier plan,
 * plus the estimated existing inventory and a fixed read/lag margin. 2x/4x is a
 * safety heuristic, NOT an upper bound on billed I/O. Even dry runs consume reads.
 */
export function reconcileUsageForAdmission(
  input: AdmissionInput,
): AdmissionResult {
  const { deployment, season, plan, budget, retention, io, now } = input;
  validatePolicy(budget, retention, io);
  const violations: string[] = [];
  if (!Number.isInteger(season) || season < 1920 || season > 2200)
    violations.push("INVALID_SEASON");
  const expectedRetention =
    season <= retention.currentSeason &&
    season >= retention.currentSeason - retention.completedSeasons;
  const e = plan.estimate;
  const estimateKeys = [
    "objects",
    "changedObjects",
    "reusedObjects",
    "removedObjects",
    "jsonBytes",
    "nativeIndexBytes",
    "writeBytes",
    "seasonPeakBytes",
    "globalPeakBytes",
  ] as const;
  const validEstimate =
    !!e &&
    estimateKeys.every((key) => byteCount(e[key])) &&
    e.objects === e.changedObjects + e.reusedObjects &&
    e.seasonPeakBytes >= e.writeBytes &&
    e.globalPeakBytes >= e.seasonPeakBytes;
  if (plan.season !== season) violations.push("PLAN_WRONG_SEASON");
  if (plan.outcome !== "planned" && plan.outcome !== "noop")
    violations.push("NOT_A_DRY_RUN_PLAN");
  if (!validEstimate) violations.push("INVALID_ESTIMATE");
  if (
    !plan.admitted ||
    !Array.isArray(plan.violations) ||
    plan.violations.length
  )
    violations.push("BACKEND_PLAN_REJECTED");
  if (plan.playDetailRetained !== expectedRetention)
    violations.push("PLAN_RETENTION_MISMATCH");
  const noop = plan.outcome === "noop";
  if (
    noop &&
    (!validEstimate ||
      e.writeBytes !== 0 ||
      e.changedObjects !== 0 ||
      e.removedObjects !== 0)
  )
    violations.push("INVALID_NOOP");
  if (validEstimate && !noop)
    for (const key of [
      "seasonPeakBytes",
      "globalPeakBytes",
      "writeBytes",
    ] as const)
      if (e[key] > budget[key]) violations.push(`PLAN_${key}`);
  if (!noop && !io.acknowledgeDeploymentOnly)
    violations.push("TEAM_USAGE_UNVERIFIED");
  const floor = input.reservedMonthlyFloorBytes ?? 0;
  if (!byteCount(floor)) violations.push("INVALID_RESERVE_LEDGER");
  const estimatedIoReserveBytes =
    noop || !validEstimate
      ? 0
      : io.multiplier * budget.writeBytes +
        2 * Math.max(e.nativeIndexBytes, e.seasonPeakBytes - e.writeBytes) +
        io.reserveBytes;
  let actualMonthlyBytes: number | null = null;
  let reconciledMonthlyBytes: number | null = null;
  let projectedMonthlyBytes: number | null = null;
  let effectiveMonthlyBudgetBytes = io.monthlyBudgetBytes;
  let seedStatus: AdmissionResult["seedStatus"] = "unknown-or-incomplete";
  try {
    const usage = validateUsageSnapshot(input.usage, deployment, now);
    actualMonthlyBytes = usage.actualMonthlyBytes;
    seedStatus = usage.seedStatus;
    effectiveMonthlyBudgetBytes = Math.min(
      io.monthlyBudgetBytes,
      usage.monthlyLimitBytes ?? Infinity,
    );
    reconciledMonthlyBytes = Math.max(actualMonthlyBytes, floor);
    projectedMonthlyBytes = reconciledMonthlyBytes + estimatedIoReserveBytes;
    if (
      !byteCount(projectedMonthlyBytes) ||
      projectedMonthlyBytes >= effectiveMonthlyBudgetBytes
    )
      violations.push("MONTHLY_DATABASE_IO_BUDGET");
  } catch (error) {
    violations.push(
      error instanceof OperatorError ? error.message : "USAGE_UNAVAILABLE",
    );
  }
  return {
    admitted: violations.length === 0,
    violations,
    accountingScope: "deployment-only",
    teamUsageVerified: false,
    actualMonthlyBytes,
    reconciledMonthlyBytes,
    estimatedIoReserveBytes,
    projectedMonthlyBytes,
    effectiveMonthlyBudgetBytes,
    seedStatus,
    operatorNotice:
      "Check shared team usage/limits independently before writes. Deployment counters and I/O reserves do not guarantee free usage; reserves are not billed usage. Dry runs also consume reads. Serialize operators; telemetry can lag.",
  };
}
