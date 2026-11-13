# Operator scripts

`scripts/convex/refresh.ts` is an authenticated trigger and status client. Source downloads, modeling and native document writes run inside Convex, not on the operator's machine.

Install dependencies with `bun install --frozen-lockfile`. The command needs Node 22.13 or newer and either a matching `CONVEX_DEPLOY_KEY` in the shell environment or a saved Convex CLI login. It does not load `.env.local` itself.

Replace `NAME` with the exact deployment name:

```sh
# Read-only status for one season:
bun run data:refresh --deployment NAME --from 2024 --status

# Refresh an inclusive range, confirming the same destination:
bun run data:refresh --deployment NAME --from 2024 --to 2025 --confirm-deployment NAME
```

`--to` defaults to `--from`. Years must be between 1920 and the current UTC year, but valid years do not guarantee upstream coverage. Status also requires authentication; refresh requires matching destination confirmation. There is no implicit target or default season range.

Deploy the backend before refreshing each desired season. No live deployment or refresh has been performed as part of these changes. See [CONVEX.md](CONVEX.md) for generation lifecycle, failures, scheduling and migration limits.
