import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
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
