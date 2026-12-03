import { footballTeamId } from "../../src/lib/football/ids";
import {
  currentTeamId,
  franchiseAbbreviation,
  teamAbbreviationFor,
  teamIdFor,
} from "../../src/lib/football/franchises";
import type { SourceRow } from "./model";
import { espnId, esbId, gsisId, gsisItId, pfrId, text } from "./model_values";

/** A source's team code in a season, as a team id. Every publisher's code goes
 * through the shared registry (src/lib/football/franchises): release-file
 * codes, the league's club codes and ESPN's abbreviations name the same clubs.
 * A code the registry does not know that season stays an observation of that
 * season alone; it is never guessed into a franchise. */
export function teamId(value: string | undefined, season?: number): string | null {
  const abbr = text(value)?.toUpperCase();
  if (!abbr || ["FA", "UNK", "TOT", "2TM", "3TM", "4TM"].includes(abbr)) return null;
  if (season !== undefined) {
    const known = teamIdFor(abbr, season);
    if (known) return known;
    if (/^[A-Z0-9-]{1,3}$/.test(abbr)) return `historical-${season}-${abbr}`;
    return season >= 1999 && /^[A-Z0-9-]{1,8}$/.test(abbr) ? `historical-${abbr}` : null;
  }
  try {
    return footballTeamId(abbr);
  } catch {
    return /^[A-Z0-9-]{1,8}$/.test(abbr) ? `historical-${abbr}` : null;
  }
}
/** Match the shared question parser's franchise vocabulary, not a second ID scheme. */
export function teamAbbreviation(value: string, season?: number): string {
  if (season !== undefined) return teamAbbreviationFor(value, season);
  const id = currentTeamId(value);
  return (id && franchiseAbbreviation(id)) ?? value.toUpperCase();
}
function externalAliases(row: SourceRow): string[] {
  const espn = espnId(row.espn_id);
  const pfr = pfrId(row.pfr_id);
  const it = gsisItId(row.gsis_it_id);
  // Historical player files sometimes carry ESB values in the gsis_id column.
  const esb = esbId(row.esb_id) ?? esbId(row.gsis_id);
  return [
    ...(espn ? [espn, `espn-${espn}`] : []),
    ...(pfr ? [pfr] : []),
    ...(it ? [it] : []),
    ...(esb ? [esb] : []),
  ];
}
export function addCandidate(map: Map<string, Set<string>>, alias: string, target: string) {
  if (!map.has(alias)) map.set(alias, new Set());
  map.get(alias)!.add(target);
}
export function uniqueAliases(map: Map<string, Set<string>>): { alias: string; target: string }[] {
  return [...map]
    .flatMap(([alias, targets]) => (targets.size === 1 ? [{ alias, target: [...targets][0] }] : []))
    .sort((a, b) => a.alias.localeCompare(b.alias));
}
/** Ambiguous source crosswalks never merge GSIS identities or publish aliases. */
export function identities(rows: SourceRow[]) {
  const prefixes = ["pfr-", "espn-", "gsis-it-", "esb-"];
  function preferred(row: SourceRow): { id: string; rank: number } | null {
    const native = gsisId(row.gsis_id);
    if (native) return { id: native, rank: 0 };
    const aliases = externalAliases(row);
    for (const [index, prefix] of prefixes.entries()) {
      const id = aliases.find((a) => a.startsWith(prefix));
      if (id) return { id, rank: index + 1 };
    }
    return null;
  }
  // Only uniqueness matters: null means conflicting targets. Avoid a separate
  // Set allocation for each of the all-history crosswalk's many aliases.
  type Crosswalk = Map<string, string | null>;
  const anchors: Crosswalk[] = Array.from({ length: prefixes.length + 1 }, () => new Map());
  function add(index: Crosswalk, alias: string, target: string | null) {
    if (!index.has(alias)) index.set(alias, target);
    else if (index.get(alias) !== target) index.set(alias, null);
  }
  const resolve = (row: SourceRow): string | null => {
    const own = preferred(row);
    if (!own) {
      // Observation-local IDs are not crosswalk identities. Accept one only
      // when every provider ID is absent, never to conceal a malformed ID.
      // Keep this outside preferred(): local records must not create aliases,
      // and a failed/ambiguous provider resolution must never fall back here.
      if (
        ["gsis_id", "gsis_it_id", "esb_id", "espn_id", "pfr_id"].some(
          (key) => text(row[key]) !== null,
        )
      )
        return null;
      const local = row.source_record_id;
      return /^roster-[a-f0-9]{20}$/.test(local ?? "") ? local : null;
    }
    if (own.rank === 0) return own.id;
    const aliases = externalAliases(row);
    let target: string | undefined;
    for (let rank = 0; rank < own.rank; rank++) {
      for (const alias of aliases) {
        const candidate = anchors[rank].get(alias);
        if (candidate === null) return null;
        if (candidate === undefined) continue;
        if (target !== undefined && target !== candidate) return null;
        target = candidate;
      }
    }
    // Equal-strength source IDs are never merged by a weaker, shared crosswalk.
    return target ?? own.id;
  };
  // Resolve one namespace at a time, so row order cannot select an identity.
  // This also links an ESB-only roster to an unambiguous GSIS-IT-only bio.
  for (let rank = 0; rank < anchors.length; rank++) {
    for (const row of rows) {
      if (preferred(row)?.rank !== rank) continue;
      const id = resolve(row);
      if (id) for (const alias of externalAliases(row)) add(anchors[rank], alias, id);
    }
  }
  const candidates: Crosswalk = new Map();
  for (const index of anchors) for (const [alias, target] of index) add(candidates, alias, target);
  return {
    resolve,
    aliases: [...candidates]
      .flatMap(([alias, target]) =>
        target !== null && alias !== target ? [{ alias, target }] : [],
      )
      .sort((a, b) => a.alias.localeCompare(b.alias)),
  };
}
