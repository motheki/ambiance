import { cloudflare } from "@cloudflare/vite-plugin";
import vinext from "vinext";
import { defineConfig, type Plugin } from "vite-plus";
import { slimLeagueData } from "./scripts/build/slim-league-data";

/** The leagues `src/lib/football/team-colors.ts` loads. */
const COLOR_LEAGUES = new Set(["nfl", "cfb"]);
const LEFT_OUT = "\0sdvplot-league-left-out";
const LEFT_OUT_ID = /^\0sdvplot-league-left-out$/;
/** How sdvplot names a data file: `./cfb-P3SHEYRZ.js`. */
const LEAGUE_FILE = /^\.\/([a-z0-9_]+)-[A-Z0-9]{8}\.js$/;

/**
 * sdvplot keeps each league's teams in files it imports on demand, some forty
 * leagues in all. A Worker uploads every file it could import, and those made
 * up most of its size, so only the leagues this site draws are kept. Loading
 * another one fails with the reason, rather than answering as if it had no teams.
 */
function colorLeaguesOnly(): Plugin {
  return {
    name: "sdvplot-color-leagues",
    enforce: "pre",
    resolveId: {
      filter: { id: LEAGUE_FILE },
      handler(source, importer) {
        if (!importer?.includes("/@sportsdataverse/sdvplot/dist/")) return;
        const data = LEAGUE_FILE.exec(source)?.[1];
        if (data && data !== "chunk" && !COLOR_LEAGUES.has(data)) return LEFT_OUT;
      },
    },
    load: {
      filter: { id: LEFT_OUT_ID },
      handler: () =>
        'throw new Error("This league\'s team data is left out of the build: see vite.config.ts.");',
    },
  };
}

/** A league's data file in sdvplot's package, and the league it is for. */
const LEAGUE_DATA = /\/@sportsdataverse\/sdvplot\/dist\/([a-z0-9_]+)-[A-Z0-9]{8}\.js$/;

/** The leagues that are kept carry only what chart colors are read from. */
function slimColorLeagues(): Plugin {
  return {
    name: "sdvplot-slim-league-data",
    transform: {
      filter: { id: LEAGUE_DATA },
      handler(code, id) {
        const league = LEAGUE_DATA.exec(id)?.[1];
        if (!league || !COLOR_LEAGUES.has(league)) return;
        const slim = slimLeagueData(code);
        return slim === null ? undefined : { code: slim, map: null };
      },
    },
  };
}

/** Generated code and build output: neither formatted nor linted. */
const generated = [
  "convex/_generated/**",
  "next-env.d.ts",
  ".cloudflare/**",
  ".vinext/**",
  ".next*/**",
  "dist/**",
  "data/**",
  "coverage/**",
];

export default defineConfig({
  plugins: [
    colorLeaguesOnly(),
    slimColorLeagues(),
    // No cache adapter: cached reads live in the Worker's memory, and the
    // backend stays the only store.
    vinext(),
    cloudflare({
      viteEnvironment: {
        name: "rsc",
        childEnvironments: ["ssr"],
      },
    }),
  ],
  // The Cloudflare plugin writes server source maps whenever the Worker has
  // observability on. Two RSC plugin steps edit code without a map, which
  // Rolldown reports for every environment as a map that is likely wrong.
  build: { sourcemap: false },
  fmt: { ignorePatterns: generated },
  lint: {
    plugins: ["eslint", "typescript", "unicorn", "oxc", "react", "nextjs", "jsx-a11y"],
    ignorePatterns: generated,
    options: { typeAware: true, typeCheck: true },
    // Rules the code was not written against. Turn one on with its fixes.
    rules: {
      "no-useless-escape": "off",
      "no-setter-return": "off",
      "jsx-a11y/click-events-have-key-events": "off",
      "jsx-a11y/label-has-associated-control": "off",
      "jsx-a11y/no-interactive-element-to-noninteractive-role": "off",
      "jsx-a11y/no-noninteractive-element-interactions": "off",
      "jsx-a11y/no-redundant-roles": "off",
      "jsx-a11y/prefer-tag-over-role": "off",
      "unicorn/no-new-array": "off",
      "unicorn/no-useless-spread": "off",
      "unicorn/prefer-string-starts-ends-with": "off",
      "typescript/no-base-to-string": "off",
      "typescript/no-meaningless-void-operator": "off",
      "typescript/no-misused-spread": "off",
      "typescript/no-redundant-type-constituents": "off",
      "typescript/restrict-template-expressions": "off",
    },
    overrides: [
      {
        // bun:test types `expect(...).rejects`, `mock.module` and spied methods
        // in ways these rules misread; tests also mock an element or two bare.
        files: ["__tests__/**"],
        rules: {
          "typescript/await-thenable": "off",
          "typescript/unbound-method": "off",
          "typescript/no-floating-promises": "off",
          "typescript/require-array-sort-compare": "off",
          "jsx-a11y/anchor-has-content": "off",
        },
      },
    ],
  },
});
