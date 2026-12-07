# Ambiance

An NFL and college football statistics explorer built with Next.js, React and Convex.

## Development

Use Node.js 22.13 or newer, Bun and the Vercel CLI. Settings live in the Vercel project's environment variables, never in a file.

```sh
bun install --frozen-lockfile
vercel link --repo   # once per checkout
bun run dev          # Next.js with the project's Development settings
bun run format       # oxfmt, at 100 columns
bun run check        # formatting, lint, types and the offline test suites
```

The test suites use synthetic data and reach no deployment. `package.json` lists the single-suite scripts and the `data:*` operator commands.

## What the checks cannot see

- A missing statistic is unknown, never zero.
- Pages and API responses credit a publisher by name and say nothing of how its data is acquired.
