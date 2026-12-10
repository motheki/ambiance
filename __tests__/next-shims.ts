/** Tests import the site's components outside the Vite build, where nothing
 * maps `next/*` to the vinext modules that stand in for them. Map those
 * imports here, from vinext's own table, so tests run the code the site ships. */
import { plugin } from "bun";
// @ts-expect-error vinext ships this table without a declaration.
import shims from "vinext/shims/public-shim-map.json";

plugin({
  name: "next-shims",
  setup(build) {
    for (const [specifier, { shim }] of Object.entries(shims as Record<string, { shim: string }>))
      build.module(specifier, async () => ({
        exports: await import(`vinext/shims/${shim}`),
        loader: "object",
      }));
  },
});
