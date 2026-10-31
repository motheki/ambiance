import "server-only";
import { createNflStore } from "./nfl-store";
import type { NflDataset } from "./nfl-types";

// Lazy: module import/build does not open a connection or fetch upstream data.
const store = createNflStore();
export async function getNflDataset(
  season?: number,
): Promise<NflDataset | null> {
  return store.getDataset(season);
}
export const importNflData = () => store.importSeasons();
