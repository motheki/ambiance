import { v } from "convex/values";

// Read-only compatibility validators for stored legacy financial/certification
// metadata. There is no bootstrap operation or ledger admission on paid refreshes.
export const maintenance = v.object({
  spentBytes: v.number(),
  pages: v.number(),
  schedulerRows: v.number(),
  cursor: v.union(v.string(), v.null()),
  scanBefore: v.number(),
  scannedBefore: v.number(),
});
export const inertReceipt = v.object({
  version: v.literal(1),
  verifiedAt: v.number(),
  accountedBytes: v.number(),
});
