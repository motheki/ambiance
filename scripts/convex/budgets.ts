/** Shared backend ceilings may tighten operator policy, never loosen it. */
import * as c from "../../convex/compact";
import type { Budget } from "../../convex/compact";

export const MiB = 1024 ** 2;
export const HARD_MAX_STORAGE_BUDGET: Readonly<Budget> = Object.freeze({
  seasonPeakBytes: 256 * MiB,
  globalPeakBytes: 384 * MiB,
  writeBytes: 256 * MiB,
});
const OPERATOR_DEFAULT_CEILINGS: Readonly<Budget> = {
  seasonPeakBytes: 96 * MiB,
  globalPeakBytes: 384 * MiB,
  writeBytes: 64 * MiB,
};

/** Accept MAX_BUDGET when the backend exports it. Older backends expose only
 * FREE_GLOBAL_BYTES; without either, conservatively cap global at its default.
 * Keep operator defaults no larger than before when backend defaults increase.
 * Injectable values let tests cover upcoming backend exports without mocks/I/O.
 */
export function storageBudgetPolicy(backend: {
  DEFAULT_BUDGET: Budget;
  MAX_BUDGET?: Budget;
  FREE_GLOBAL_BYTES?: number;
}): { max: Budget; defaults: Budget } {
  const backendMax = backend.MAX_BUDGET ?? {
    ...HARD_MAX_STORAGE_BUDGET,
    globalPeakBytes:
      backend.FREE_GLOBAL_BYTES ?? backend.DEFAULT_BUDGET.globalPeakBytes,
  };
  if (
    [
      ...Object.values(backend.DEFAULT_BUDGET),
      ...Object.values(backendMax),
      ...(backend.FREE_GLOBAL_BYTES === undefined
        ? []
        : [backend.FREE_GLOBAL_BYTES]),
    ].some((n) => !Number.isSafeInteger(n) || n < 0)
  )
    throw new Error("INVALID_BACKEND_BUDGET_POLICY");
  const max: Budget = {
    seasonPeakBytes: Math.min(
      HARD_MAX_STORAGE_BUDGET.seasonPeakBytes,
      backendMax.seasonPeakBytes,
    ),
    globalPeakBytes: Math.min(
      HARD_MAX_STORAGE_BUDGET.globalPeakBytes,
      backendMax.globalPeakBytes,
      backend.FREE_GLOBAL_BYTES ?? Infinity,
    ),
    writeBytes: Math.min(
      HARD_MAX_STORAGE_BUDGET.writeBytes,
      backendMax.writeBytes,
    ),
  };
  const defaults: Budget = {
    seasonPeakBytes: Math.min(
      OPERATOR_DEFAULT_CEILINGS.seasonPeakBytes,
      backend.DEFAULT_BUDGET.seasonPeakBytes,
      max.seasonPeakBytes,
    ),
    globalPeakBytes: Math.min(
      OPERATOR_DEFAULT_CEILINGS.globalPeakBytes,
      backend.DEFAULT_BUDGET.globalPeakBytes,
      max.globalPeakBytes,
    ),
    writeBytes: Math.min(
      OPERATOR_DEFAULT_CEILINGS.writeBytes,
      backend.DEFAULT_BUDGET.writeBytes,
      max.writeBytes,
    ),
  };
  return { max, defaults };
}

export const { max: MAX_STORAGE_BUDGET, defaults: DEFAULT_STORAGE_BUDGET } =
  storageBudgetPolicy(c);
