/** Public source inventory. Credentials are used only for api.github.com metadata. */
import { createHash } from "node:crypto";

export interface Asset {
  id: string;
  repository: string;
  family: string;
  name: string;
  url: string;
  version: string;
  license: { id: string; source: string };
  release_description?: string;
}
export interface Inventory {
  assets: Asset[];
  excluded: { url: string; reason: string }[];
}
export const CORE = [
  "schedules",
  "teams",
  "players",
  "rosters",
  "stats_player",
  "stats_team",
  "pbp",
];
export function variant(asset: Pick<Asset, "repository" | "family" | "name">) {
  const stem = asset.name
    .replace(/\.[^.]+$/, "")
    .replace(/(?<!\d)(?:19|20)\d{2}(?!\d)/g, "year");
  return [asset.repository, asset.family, stem]
    .join("__")
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_");
}
export function fingerprint(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
export function license(family: string, repository: string) {
  return {
    id: ["ftn_charting", "pbp_participation"].includes(family)
      ? "CC-BY-SA-4.0"
      : repository === "nflverse-data"
        ? "CC-BY-4.0"
        : "data-license-unverified",
    source:
      repository === "nflverse-data"
        ? "https://github.com/nflverse/nflverse-data/blob/master/LICENSE"
        : `https://github.com/${repository === "ffopportunity" ? "ffverse/ffopportunity" : "dynastyprocess/data"}`,
  };
}
interface Release {
  tag_name: string;
  body?: string;
  assets: {
    id: number;
    name: string;
    browser_download_url: string;
    size: number;
    digest?: string;
    updated_at: string;
  }[];
}
export function releaseInventory(
  repository: string,
  releases: Release[],
): Inventory {
  const assets: Asset[] = [],
    excluded: Inventory["excluded"] = [];
  for (const release of releases) {
    const names = new Set(release.assets.map((a) => a.name));
    for (const asset of release.assets) {
      const supported =
        asset.name.endsWith(".parquet") ||
        (asset.name.endsWith(".csv") &&
          !names.has(asset.name.replace(/\.csv$/, ".parquet")));
      if (!supported || release.tag_name === "test") {
        excluded.push({
          url: asset.browser_download_url,
          reason:
            asset.name.endsWith(".rds") &&
            !names.has(asset.name.replace(/\.rds$/, ".parquet")) &&
            !names.has(asset.name.replace(/\.rds$/, ".csv"))
              ? "RDS-only archive: retained in existing raw tables; not refreshed"
              : "alternate format or non-tabular/test artifact",
        });
        continue;
      }
      assertSourceUrl(asset.browser_download_url);
      assets.push({
        id: `${repository}--${release.tag_name}--${asset.name.replace(/\.[^.]+$/, "")}`,
        repository,
        family: release.tag_name,
        name: asset.name,
        url: asset.browser_download_url,
        version: fingerprint([
          asset.id,
          asset.size,
          asset.digest,
          asset.updated_at,
        ]),
        license: license(release.tag_name, repository),
        release_description: release.body,
      });
    }
  }
  return { assets, excluded };
}
export function assertSourceUrl(url: string) {
  const parsed = new URL(url);
  if (
    parsed.protocol !== "https:" ||
    parsed.hostname !== "github.com" ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    !/^\/(nflverse\/nflverse-data\/releases\/download|ffverse\/ffopportunity\/releases\/download|dynastyprocess\/data\/raw)\//.test(
      parsed.pathname,
    )
  )
    throw new Error("Unexpected source URL");
}
async function github<T>(path: string): Promise<T> {
  const response = await fetch(`https://api.github.com/${path}`, {
    headers: {
      Accept: "application/vnd.github+json",
      ...(process.env.GH_TOKEN
        ? { Authorization: `Bearer ${process.env.GH_TOKEN}` }
        : {}),
    },
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok)
    throw new Error(`GitHub inventory request failed (${response.status})`);
  return response.json() as Promise<T>;
}
export async function discover(): Promise<Inventory> {
  const inventory: Inventory = { assets: [], excluded: [] };
  for (const [name, repo] of [
    ["nflverse-data", "nflverse/nflverse-data"],
    ["ffopportunity", "ffverse/ffopportunity"],
  ]) {
    const releases: Release[] = [];
    for (let page = 1; ; page++) {
      const rows = await github<Release[]>(
        `repos/${repo}/releases?per_page=100&page=${page}`,
      );
      releases.push(...rows);
      if (rows.length < 100) break;
    }
    const found = releaseInventory(name, releases);
    inventory.assets.push(...found.assets);
    inventory.excluded.push(...found.excluded);
  }
  const { sha } = await github<{ sha: string }>(
    "repos/dynastyprocess/data/commits/master",
  );
  const tree = await github<{
    truncated: boolean;
    tree: { path: string; sha: string }[];
  }>(`repos/dynastyprocess/data/git/trees/${sha}?recursive=1`);
  if (tree.truncated) throw new Error("Truncated DynastyProcess inventory");
  const wanted = [
    "db_playerids.csv",
    "db_fpecr_latest.csv",
    "fp_latest_weekly.csv",
    "db_fpecr.parquet",
  ];
  for (const name of wanted) {
    const item = tree.tree.find((x) => x.path === `files/${name}`);
    if (!item) throw new Error(`Missing DynastyProcess asset: ${name}`);
    const url = `https://github.com/dynastyprocess/data/raw/${sha}/files/${name}`;
    assertSourceUrl(url);
    inventory.assets.push({
      id: `dynastyprocess--fantasy--${name.replace(/\.[^.]+$/, "")}`,
      repository: "dynastyprocess",
      family: "fantasy",
      name,
      url,
      version: item.sha,
      license: license("fantasy", "dynastyprocess"),
    });
  }
  inventory.assets.sort((a, b) => a.id.localeCompare(b.id));
  if (
    new Set(inventory.assets.map((a) => a.id)).size !== inventory.assets.length
  )
    throw new Error("Duplicate source asset IDs");
  for (const family of CORE) {
    const members = inventory.assets.filter(
      (a) =>
        a.repository === "nflverse-data" &&
        a.family === family &&
        (!["stats_player", "stats_team"].includes(family) ||
          a.name.includes("_week_")),
    );
    if (
      !members.length ||
      new Set(members.map(variant)).size !== 1 ||
      members.some((a) => a.license.id !== "CC-BY-4.0")
    )
      throw new Error(`Ambiguous or missing canonical input: ${family}`);
  }
  return inventory;
}
