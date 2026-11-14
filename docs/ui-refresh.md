# Tan UI refresh

The interface uses UI SDK's headless controls with Ambiance's original tan palette.
The responsive player explorer sits beside the question panel on wide screens;
mobile keeps a single column and scrollable data tables. Dark mode uses warm brown
surfaces and tan accents. Controls keep visible labels, 44px targets, and focus rings.

Active inputs, filters, action buttons, game toggles, and separators use UI SDK.
Inputs and filters use value callbacks so keyboard and agent actions update the
same application state. The client-only agent bridge registers WebMCP tools when
supported; actions requiring confirmation are refused. Ordinary browsers need no
WebMCP support. Native links remain links.

## Version control reconciliation

Three abandoned local heads had identical trees to their published fixes:
`27acc4d6` / `af1bfeb3`, `7bd0e9dc` / `81e4c092`, and `e8478590` / `1866c3b4`.
The fourth (`58ba073a` / `de3606a2`) differed only in generated agent instructions
and removed TypeScript comments. Keep the current AGENTS instructions and current
Convex configuration. All application fixes remain in the ancestry of master.
The obsolete `feat/daily-scores-and-schedule` bookmark is removed. The existing
local code cleanup is preserved separately from the UI change.

Jujutsu remains the local source of truth. The colocated Git store and configured
remotes remain available for GitHub, Vercel, and the existing Radicle setup.

## Verification

| Command                                     | Exit | Result                                                                                                  |
| ------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------- |
| `bun run typecheck`                         | 0    | Next route generation and TypeScript                                                                    |
| `bun run lint`                              | 0    | ESLint                                                                                                  |
| `bun test`                                  | 0    | 241 application and contract tests                                                                      |
| `bun run test:convex`                       | 0    | 343 passed, 3 existing opt-in tests skipped                                                             |
| `bun run test:ui`                           | 0    | Agent discovery/actions, keyboard focus, and empty question validation                                  |
| `NEXT_BUILD_DIR=.next-verify bun run build` | 0    | Production build and prerendering                                                                       |
| `bunx playwright install chromium`          | 0    | Browser test runtime                                                                                    |
| `bun run test:browser`                      | 0    | Light/dark desktop and 390px mobile layout, keyboard filters, popup bounds, contrast, no browser errors |

The browser tests start the local production build on port 3127 and use the configured
read-only football data access. Run them after the build with working `.env.local`
credentials. They do not run as part of the default offline `bun test` suite.
Screenshots and browser artifacts are stored in ignored `.tmp/` paths.

Measured light/dark text contrast was 11.81/14.19; muted text 6.51/7.47;
select borders 3.44/4.06; active navigation text 10.40/10.14.
These measurements cover the sampled surfaces, not a full accessibility audit.

Early verification runs failed (exit 1) on obsolete native-select SSR expectations,
a server/client boundary in the button wrapper, and a second heading in the loading
fallback. These were corrected and the relevant checks rerun. UI test setup mistakes
about agent query result shape and labels were also corrected. The installed docs
and types agreed; query results place choices in each returned component's `items`.

UI SDK is a beta dependency. Automated browser coverage is Chromium; Safari and
Firefox were not checked. WebMCP availability depends on the browser.
