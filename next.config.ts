import type { NextConfig } from "next";

const buildDir = process.env.NEXT_BUILD_DIR ?? ".next";
if (!/^\.next(?:-[a-zA-Z0-9_-]+)?$/.test(buildDir)) {
  throw new Error("NEXT_BUILD_DIR must be .next or a dedicated .next-* directory.");
}
const nextConfig: NextConfig = {
  agentRules: false,
  // Isolate parent production builds without disturbing the running dev cache.
  distDir: buildDir,
  cacheComponents: true,
  partialPrefetching: true,
  // NFL pages moved under /nfl. Permanent (308) redirects keep the query string.
  async redirects() {
    return [
      { source: "/players", destination: "/nfl/players", permanent: true },
      { source: "/players/:id", destination: "/nfl/players/:id", permanent: true },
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
      { source: "/college/search", destination: "/college/players", permanent: true },
    ];
  },
  images: {
    // Only thumbnails (40px) and profile portraits (96–128px), up to 2x.
    deviceSizes: [256],
    imageSizes: [40, 80, 96, 128, 192],
    qualities: [75],
    formats: ["image/webp"],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "static.www.nfl.com",
        pathname: "/image/private/**",
      },
      {
        protocol: "https",
        hostname: "static.www.nfl.com",
        pathname: "/image/upload/**",
      },
      {
        protocol: "https",
        hostname: "a.espncdn.com",
        pathname: "/i/teamlogos/nfl/**",
      },
      {
        protocol: "https",
        hostname: "a.espncdn.com",
        pathname: "/i/headshots/nfl/**",
      },
      {
        protocol: "https",
        hostname: "a.espncdn.com",
        pathname: "/i/teamlogos/ncaa/**",
      },
      {
        protocol: "https",
        hostname: "a.espncdn.com",
        pathname: "/i/headshots/college-football/**",
      },
    ],
    minimumCacheTTL: 86400,
  },
};

export default nextConfig;
