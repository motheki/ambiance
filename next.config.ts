import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  // Cached data lives in the Worker's memory, which is 128 MB in all.
  cacheMaxMemorySize: 32 * 1024 * 1024,
  // Seconds the browser keeps a page it has fetched. A page that reads its
  // query string is kept for `dynamic`, which is 0 unless set: every link to
  // such a page then fetched it again, and every page here reads `season`.
  experimental: { staleTimes: { dynamic: 300, static: 300 } },
  // NFL pages moved under /nfl. Permanent (308) redirects keep the query string.
  async redirects() {
    return [
      { source: "/players", destination: "/nfl/players", permanent: true },
      {
        source: "/players/:id",
        destination: "/nfl/players/:id",
        permanent: true,
      },
      { source: "/teams", destination: "/nfl/teams", permanent: true },
      { source: "/teams/:id", destination: "/nfl/teams/:id", permanent: true },
      { source: "/games", destination: "/nfl/games", permanent: true },
      { source: "/games/:id", destination: "/nfl/games/:id", permanent: true },
      {
        source: "/college/search",
        has: [{ type: "query", key: "query", value: "(?<query>.*)" }],
        destination: "/college/players?q=:query",
        permanent: true,
      },
      {
        source: "/college/search",
        destination: "/college/players",
        permanent: true,
      },
    ];
  },
  // Headshots and logos are resized by their publishers' CDNs (see
  // src/components/data/image-url.ts), so nothing depends on the metered optimizer.
  images: { unoptimized: true },
};

export default nextConfig;
