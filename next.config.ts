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
