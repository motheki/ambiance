import { cloudflare } from "@cloudflare/vite-plugin";
import { fileURLToPath } from "node:url";
import vinext from "vinext";
// @ts-expect-error vinext ships this table without a declaration.
import shims from "vinext/shims/public-shim-map.json";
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

/** The tests run outside the site's build: `vp test` sets this before it
 * reads the config. */
const testing = process.env.VITEST === "true";

/** Tests import the site's components where no plugin maps `next/*` to the
 * vinext modules that stand in for them. Mapped here from vinext's own table,
 * tests run the code the site ships. */
const testAliases = [
  { find: /^@\//, replacement: fileURLToPath(new URL("./src/", import.meta.url)) },
  ...Object.entries(shims as Record<string, { shim: string }>).map(([specifier, { shim }]) => ({
    find: new RegExp(`^${specifier}$`),
    replacement: `vinext/shims/${shim}`,
  })),
];

/** Every suite is offline: the setup file refuses live settings and drops
 * credentials before a test runs. */
const offline = ["./__tests__/setup.ts"];

export default defineConfig({
  plugins: testing
    ? []
    : [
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
  resolve: testing ? { alias: testAliases } : undefined,
  test: {
    // A mock keeps its calls until a test clears them, as these suites were
    // written: an assertion that nothing was called then covers the setup too.
    clearMocks: false,
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["__tests__/{unit,integration}/**/*.test.ts"],
          setupFiles: offline,
        },
      },
      {
        extends: true,
        test: {
          name: "convex",
          include: ["__tests__/convex/**/*.test.ts"],
          setupFiles: offline,
          testTimeout: 30_000,
        },
      },
      {
        extends: true,
        test: {
          name: "ui",
          include: ["__tests__/ui/**/*.test.tsx"],
          environment: "jsdom",
          setupFiles: [...offline, "./__tests__/ui/setup.ts"],
        },
      },
    ],
  },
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
        // Vitest types `expect(...).rejects`, module mocks and spied methods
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
