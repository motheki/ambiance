// @vitest-environment node
import { spawnSync } from "node:child_process";
import { expect, test } from "vitest";

// Opt in: public, credential-free NFLverse GETs only. Every Convex call is mocked.
// A fresh Node process avoids counting Vitest's heap or hiding peaks with forced GC.
// Production compression adds scratch allocations during planning/write estimation.
// Accept <=448 MiB, reserving 64 MiB below the unchanged 512 MiB runtime ceiling.
// Two sequential fresh full-play 2025 profiles on 2026-11-13 peaked at 436.8 and
// 444.2 MiB, with identical fingerprints/counts and completed mock publication.
// This is a regression guard, not a guarantee against runtime/GC variance.
test.skipIf(process.env.NFLVERSE_LIVE_PROFILE !== "1")(
  "live 2025 fetch/model/publication stays at or below 448 MiB RSS without dropping fields",
  () => {
    const child = spawnSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "--input-type=module",
        "-e",
        `
      import { fetchSeason } from './convex/nflverse/source.ts';
      import { runRefresh } from './convex/nflverse/refresh_runner.ts';
      import { getFunctionName } from 'convex/server';
      const started = Date.now();
      const phases = [];
      let observedRSS = 0;
      const sample = () => observedRSS = Math.max(observedRSS, process.memoryUsage().rss);
      const sampler = setInterval(sample, 10);
      sampler.unref();
      const memory = (phase) => {
        sample();
        phases.push({phase, elapsedMs: Date.now()-started,
          ...process.memoryUsage(), maxRSSKiB: process.resourceUsage().maxRSS});
      };
      memory('start');
      let batches = 0, objects = 0, rows;
      const ctx = {
        runQuery: async (ref) => {
          if (!getFunctionName(ref).endsWith(':status')) throw Error('unexpected query');
          memory('plan');
          return {active:null,latest:null,root:null,fingerprint:null,
            storedBytes:0,globalBytes:0,pending:null};
        },
        runMutation: async (ref,args) => {
          const name = getFunctionName(ref);
          JSON.stringify(args); // include publication argument serialization
          if (name.endsWith(':begin')) return 'mock-generation';
          if (name.endsWith(':put')) {
            batches++; objects += args.objects.length; return args.objects.length;
          }
          if (name.endsWith(':activate')) return null;
          throw Error(name);
        },
      };
      const result = await runRefresh(ctx, 2025, async (season, plays) => {
        const input = await fetchSeason(season, fetch, plays);
        rows = Object.fromEntries(Object.entries(input).filter(([,v])=>Array.isArray(v))
          .map(([k,v])=>[k,v.length]));
        memory('fetched');
        return input;
      }, {retention:{currentSeason:2026,completedSeasons:2}});
      memory('done');
      clearInterval(sampler);
      console.log(JSON.stringify({result,batches,objects,rows,phases,
        maxRSSMiB:Math.max(observedRSS/1024**2, process.resourceUsage().maxRSS/1024)}));
    `,
      ],
      { encoding: "utf8", maxBuffer: 1024 * 1024 },
    );
    expect(child.status, child.stderr || child.stdout).toBe(0);
    const report = JSON.parse(child.stdout);
    // Keep successful profiles visible too; Vitest can suppress passing console logs.
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
    expect(report.result.outcome).toBe("published");
    expect(report.objects).toBe(report.result.estimate.objects);
    expect(report.rows.plays).toBeGreaterThan(40_000);
    expect(report.maxRSSMiB).toBeLessThanOrEqual(448);
  },
  8 * 60_000,
);
