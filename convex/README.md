# Board and draft contracts

Shared application types live in `src/lib/board-types.ts`. `BoardPlayer` is
`Ranked<Player>` using the existing model's `Player`, not a second player model.
`Board` preserves every rich field from `data/draft/draft-board.json`.

## Public API

Import `{ api }` from `convex/_generated/api` (using the appropriate relative path).

- `api.boards.current({}) -> Board | null`. Returns an object, **not JSON text**.
  Published boards additionally have `snapshotId: string`; the field is optional
  in `Board` so original file artifacts retain the same shared type.
- `api.drafts.get({ secret: string }) -> { state: DraftState; revision: number } | null`.
  An unknown valid capability returns `null`. No ID-based or list endpoint exists.
- `api.drafts.save({ secret: string, state: DraftState, expectedRevision: number }) -> number`.
  Use revision `0` only for creation; each successful save returns the next revision.
  Concurrent/stale saves fail instead of silently overwriting another tab.

`createDraftSecret()` in `src/lib/draft.ts` uses `crypto.getRandomValues` for 32
random bytes, encoded as 64 lowercase hexadecimal characters. Generate it once
per browser draft and keep it private; do not use a UUID, identity claim, URL,
analytics field, log, or human-chosen password. Losing it loses access. The DB
stores only its SHA-256 hash. Authentication/account identity grants no access.

`DraftState`:

```ts
{
  version: 1;
  season: number;
  league: BoardLeague; // all original settings, including rounds
  seat: number | null;
  picks: { id: string; owner: "mine" | "taken" }[];
  boardId?: string;
}
```

Use `initial(board)` (or `Draft.initial(board)`) and the pure draft helpers in
`src/lib/draft.ts`. `validate(unknown, board)` and `importBackup(json, board)`
accept original version-1 backups without `boardId`, validate their season,
league and picks, and bind them to the supplied board. Newly initialized or
validated persisted state carries `boardId = board.snapshotId`. Manual picks
still override recommendation preferences (injury stash round, K/DST timing,
etc.), just like the original engine. These preferences are not security rules.

Structured `ConvexError.data.code` values:

| Code                | Client behavior                                                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `REVISION_CONFLICT` | Reload the saved draft; do not blindly retry with the new revision. Error data also contains the current `revision`.                        |
| `BOARD_CHANGED`     | Stop autosaving. Explicitly start a new draft with a **new capability** and `initial(currentBoard)`. Do not strip `boardId` to bypass this. |
| `INVALID_STATE`     | Reject malformed/unknown/duplicate picks, invalid seat, draft length or roster overflow.                                                    |
| `INVALID_SECRET`    | Reject malformed capability; never substitute a predictable fallback.                                                                       |
| `INVALID_REVISION`  | Reject non-integer, negative or unsafe revision.                                                                                            |
| `BOARD_UNAVAILABLE` | No published board is available for saving, or the current snapshot is incomplete.                                                          |

Every publication has a new immutable snapshot identity, even if the artifact
is identical. Both `get` and `save` explicitly reject drafts attached to an old
snapshot. Old draft documents are not deleted or overwritten. A caller cannot
reuse the old capability to overwrite its draft after publication.

## Administrator import (no deployment)

First deploy the backend separately. The importer **never** deploys or passes
`--push`. It runs the internal `boardImport:begin`, `boardImport:append`, and
`boardImport:publish` mutations with `convex run`, disabling codegen/typecheck.
They are not available to ordinary client calls.

```sh
npx tsx scripts/import-board.ts --deployment dev:YOUR-DEPLOYMENT --dry-run
npx tsx scripts/import-board.ts --deployment dev:YOUR-DEPLOYMENT
```

The default file is `data/draft/draft-board.json`; override with `--file PATH`.
The target can come from `CONVEX_DEPLOYMENT` in the process environment,
`.env.local`, or `.env`. Explicit and configured targets must all agree; conflicting
values are rejected rather than silently overridden. Supported prefixes are `dev`,
`preview`, `prod`, `local`, and `anonymous`. Production additionally requires fresh
explicit `--confirm-production YOUR-DEPLOYMENT`.

For anonymous/local imports, `.env.local` must contain the exact selected
`CONVEX_DEPLOYMENT`. The importer deliberately omits a named deployment selector
and lets the CLI resolve that local configuration, pinning the checked value in
the child environment. It does not pass `--url` or look up a local name as a cloud
deployment. Convex 1.49's `convex run --help` advertises `--deployment`; that flag
is used only for cloud targets, not `--deployment-name`. Anonymous deployment names
must start with `anonymous-`, matching the CLI's own classification.

The configured local integration uses
`CONVEX_DEPLOYMENT=anonymous:anonymous-agent` and backend URL
`http://127.0.0.1:3210`. With a persistent `convex dev` running:

```sh
npx tsx scripts/import-board.ts --dry-run
# Run separately when ready to write the board:
npx tsx scripts/import-board.ts
```

Cloud targets require CLI administrator authentication. Credential/target
overrides (`CONVEX_DEPLOY_KEY`, `CONVEX_DEPLOYMENT_TOKEN`,
`CONVEX_SELF_HOSTED_URL`, `CONVEX_SELF_HOSTED_ADMIN_KEY`) are rejected from the
process environment and both env files, including for local targets.

Metadata and players are separate documents. Imports are staged, then atomically
published by moving a single indexed head pointer. A failed append cannot expose
an incomplete board or replace the previous one. Failed staging snapshots can be
inspected administratively; automatic deletion of history is intentionally not
part of this importer.

Limits: 2,000 players, 25 players per mutation, 32 KiB per player, 256 KiB metadata,
and 4 MiB total board JSON. Indexed reads are bounded; private saves look up only
the submitted picks, not the entire board. Import validates unique IDs, finite
numbers, league settings, rounds and coverage counts in addition to full Convex
shape validators. Oversized imports fail explicitly instead of truncating.

## Local verification and generated files

`convex-test` exercises the backend without a deployment or downloaded data.
The migration was also verified against a local anonymous deployment: generated
bindings, backend push, and a complete 568-player import succeeded. Production
has not been deployed.

Keep a local `convex dev` process running for integration and browser tests. For
current managed AI guidance when extending the backend, run
`npx convex ai-files install` (see https://docs.convex.dev/ai).

```sh
npx vitest run tests/draft.test.ts tests/convex.test.ts
npx tsc --noEmit -p convex/tsconfig.json
```
