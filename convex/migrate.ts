/** One-off rewrite of the whole-read documents into their packed form, and the
 * first build of the NFL season catalog. Each step runs in bounded transactions
 * that reschedule themselves, is safe to run again, and leaves every document
 * readable throughout: readers accept both forms.
 *
 *   npx convex run migrate:packDocuments
 *   npx convex run nflverse/storage:rebuildCatalog
 *   npx convex run migrate:status
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, internalQuery } from "./_generated/server";
import { packJson } from "./pack";
import { overviewOf } from "./cfb/stored";

const TABLES = ["cfbOverviews", "cfbLeaders", "cfbRecruiting", "footballLeaders"] as const;
const table = v.union(...TABLES.map((name) => v.literal(name)));
/** The largest of these documents is ~90 KB: 20 stay well inside a transaction. */
const PAGE = 20;

export const packDocuments = internalMutation({
  args: { table: v.optional(table), cursor: v.optional(v.union(v.string(), v.null())) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const name = args.table ?? TABLES[0];
    const cursor = args.cursor ?? null;
    let next: { isDone: boolean; continueCursor: string };
    if (name === "cfbOverviews") {
      const page = await ctx.db.query(name).paginate({ cursor, numItems: PAGE });
      for (const doc of page.page)
        if (!doc.packed)
          await ctx.db.replace(name, doc._id, {
            generation: doc.generation,
            season: doc.season,
            packed: packJson(overviewOf(doc)),
          });
      next = page;
    } else if (name === "cfbLeaders") {
      const page = await ctx.db.query(name).paginate({ cursor, numItems: PAGE });
      for (const doc of page.page)
        if (!doc.packed && doc.categories)
          await ctx.db.replace(name, doc._id, {
            generation: doc.generation,
            season: doc.season,
            packed: packJson(doc.categories),
          });
      next = page;
    } else if (name === "cfbRecruiting") {
      const page = await ctx.db.query(name).paginate({ cursor, numItems: PAGE });
      for (const doc of page.page)
        if (!doc.packed && doc.teams && doc.prospects)
          await ctx.db.replace(name, doc._id, {
            year: doc.year,
            retrievedAt: doc.retrievedAt,
            packed: packJson({ teams: doc.teams, prospects: doc.prospects }),
          });
      next = page;
    } else {
      const page = await ctx.db.query(name).paginate({ cursor, numItems: PAGE });
      for (const doc of page.page)
        if (!doc.packed && doc.metrics)
          await ctx.db.replace(name, doc._id, {
            season: doc.season,
            generation: doc.generation,
            seasonType: doc.seasonType,
            packed: packJson(doc.metrics),
          });
      next = page;
    }
    const following = TABLES[TABLES.indexOf(name) + 1];
    if (!next.isDone)
      await ctx.scheduler.runAfter(0, internal.migrate.packDocuments, {
        table: name,
        cursor: next.continueCursor,
      });
    else if (following)
      await ctx.scheduler.runAfter(0, internal.migrate.packDocuments, { table: following });
    else console.log("[migrate] every whole-read document is packed");
    return null;
  },
});

/** Documents of each table still in the plain form, and the catalog's size. */
export const status = internalQuery({
  args: {},
  returns: v.object({
    cfbOverviews: v.number(),
    cfbLeaders: v.number(),
    cfbRecruiting: v.number(),
    footballLeaders: v.number(),
    catalogSeasons: v.union(v.number(), v.null()),
  }),
  handler: async (ctx) => {
    // Plain documents are large, so each table is counted in bounded pages.
    const plain = async (name: (typeof TABLES)[number]) => {
      let count = 0;
      let bytes = 0;
      for await (const doc of ctx.db.query(name)) {
        if (!doc.packed) {
          count++;
          bytes += 100_000;
        } else bytes += doc.packed.byteLength;
        if (bytes > 3 * 1024 * 1024) break;
      }
      return count;
    };
    const catalog = await ctx.db.query("footballCatalog").first();
    return {
      cfbOverviews: await plain("cfbOverviews"),
      cfbLeaders: await plain("cfbLeaders"),
      cfbRecruiting: await plain("cfbRecruiting"),
      footballLeaders: await plain("footballLeaders"),
      catalogSeasons: catalog ? catalog.seasons.length : null,
    };
  },
});
