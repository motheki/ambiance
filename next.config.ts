import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  images: {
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
    ],
    minimumCacheTTL: 86400,
  },
  distDir: process.env.NEXT_DIST_DIR || ".next",
  experimental: {
    exposeTestingApiInProductionBuild: process.env.EXPOSE_TESTING_API === "1",
  },
};

export default nextConfig;
