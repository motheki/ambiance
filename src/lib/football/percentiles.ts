/** Mid-rank percentile (0–100) of `value` within `population`. Ties share a rank,
 * so a value equal to every peer scores 50 rather than 0 or 100. Non-finite
 * observations are ignored; an empty population has no rank. */
export function percentileRank(population: readonly number[], value: number): number {
  if (!Number.isFinite(value)) throw new Error("Percentile requires a finite value");
  let below = 0;
  let equal = 0;
  let total = 0;
  for (const peer of population) {
    if (!Number.isFinite(peer)) continue;
    total++;
    if (peer < value) below++;
    else if (peer === value) equal++;
  }
  if (!total) throw new Error("Percentile requires a population");
  return ((below + equal / 2) / total) * 100;
}
