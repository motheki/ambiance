# Self-contained draft fixtures

`board.ts` generates deterministic, entirely synthetic `Board`/`BoardPlayer`
objects with valid rich metadata, projections, history, injury reports, coaches,
news, nullable fields, and all six positions. No filesystem, network, current
clock, or ignored artifacts are required. The Convex document-size test expands
this factory to 600 players with synthetic padding, exceeding 1 MiB without
keeping a large board JSON fixture in the repository.

`legacy-golden.json` is an independent oracle generated from the original engine
at commit `14993d941cb7b62dc275986d86c933f887dc937a`, read with:

```sh
jj --ignore-working-copy file show -r @- src/ambiance/draft_engine.js
```

It records the source commit/source SHA-256 and the synthetic board SHA-256.
There is no copy of the legacy JavaScript. Normal tests neither execute `jj` nor
read the deleted source file; they import only the tracked golden JSON.

The trace uses 360 players, seats 1/6/12, and a complete 180-pick snake draft per
seat. All positions have healthy, questionable, IR, PUP, DNR and suspended
players; context includes explicit minimum rounds (including zero). The middle
seat manually drafts IR players twice, including before the stash preference
allows them. ECR differs from rank, so late K/DST ordering is exercised too.

At **every** state from zero through 180 picks, the cumulative SHA-256 covers:

- the entire ordered recommendation and availability lists;
- the full pick state, roster, counts and needs;
- next picks for all twelve seats;
- undo and version-1 backup validation results.

Round-boundary checkpoints store the cumulative digest plus readable top-five
recommendations. Final own picks, manual overrides and remaining needs provide
additional readable diagnostics. The same rule-free trace harness runs against
the historical engine during generation and the TypeScript engine during tests.

To deliberately regenerate from that exact historical revision:

```sh
npx tsx tests/fixtures/generate-legacy-golden.ts 14993d941cb7b62dc275986d86c933f887dc937a
```

The generator reads history using `--ignore-working-copy`, evaluates the original
engine in memory, and writes only the golden JSON. It does not modify git/jj
state or store engine source. Do not regenerate goldens merely to make a changed
implementation pass; compare the source and fixture hashes first.

Run the unit suite with the optional downloaded-data integration unavailable,
without renaming or touching anyone's data directory:

```sh
DRAFT_FIXTURE_ROOT=/dev/null npx vitest run
```

The model suite's separately labeled saved-data integration may skip in that
mode. Draft and Convex unit tests never depend on `DRAFT_FIXTURE_ROOT` or `data/`.
