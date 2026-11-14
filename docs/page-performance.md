# Page and profile loading

The November 2026 investigation found three avoidable waits:

- `connection()` in the shared season reader and game profile excluded content from prefetching, even though the underlying football queries were cached.
- Default links with Partial Prefetching prepared only the shared route shell. Player, team, and game identifiers and season parameters needed per-link prefetching.
- Backend queries awaited independent season, roster, and appearance reads sequentially. Player and team pages also awaited the profile before requesting the selected season's teams.

Profile links now retain default shell prefetching and request URL-specific content on hover, focus, or touch. The small main navigation opts into full per-link prefetching. Date-dependent schedule labels use a short-lived cached UTC date (60-second revalidation, 300-second expiry), so they can be prefetched without freezing the date at build time. The pages still stream their loading states when data is not ready.

Convex reads run in ordered batches of eight. Concurrent requests for the same content hash share one promise, one database read, and one decoded-budget charge. Batches still use the existing integrity validation and shared byte/row limits. No schema, stored-data, response-shape, or season-fallback migration is required. Explicit-season profile and team-list requests run together, with a second team lookup only when the profile falls back to a different season.

The responsive layout puts player search before the question panel, reduces heading space, keeps primary navigation visible, and gives player and team profiles section links. The existing light artwork remains; dark artwork and the favicon use the warm tan palette. Dark semantic tokens and input backgrounds follow the same palette. Profile portraits load eagerly; list thumbnails remain lazy.

## Validation

- `bun run typecheck`: exit 0.
- `bun run lint`: exit 0.
- `bun test`: exit 0, 241 tests.
- `bun run test:convex`: exit 0, 346 passed and 3 intentionally skipped.
- `bun run test:ui`: exit 0, 9 tests, including agent-driven controls and intent prefetch wiring.
- `NEXT_BUILD_DIR=.next-verify bun run build`: exit 0; isolated production build, preserving the dev cache.
- `bun run test:browser`: exit 0, 3 tests covering both themes, mobile overflow, keyboard filters, field contrast, profile prefetch payloads, and player → team → game navigation.
- Next.js MCP compilation and runtime probes reported no issues. React tree inspection used a running development browser.
- The loaded homepage's WCAG A/AA axe audit reported no violations after correcting the question field's disabled-button background interaction.

Direct public Convex queries were sampled before and after deployment. Response sizes were identical. These small samples include network, cache, and startup variability and do not establish production p95 latency or a site-wide speedup. The regression tests provide the reproducible evidence for concurrent-read deduplication and profile content arriving before a click.
