/** Reading a stored box score. Boxes rest packed (see ../pack); a document
 * written before packing still carries its two sides as fields until
 * cfb/migrate:packBoxes has rewritten it. */
import type { Doc } from "../_generated/dataModel";
import { unpackJson } from "../pack";
import type { CfbBoxSides } from "./schema";

export function boxSides(doc: Doc<"cfbGameBoxes">): CfbBoxSides {
  if (doc.packed) return unpackJson<CfbBoxSides>(doc.packed);
  if (doc.home && doc.away) return { home: doc.home, away: doc.away };
  throw new Error("CFB_BOX_UNREADABLE");
}
