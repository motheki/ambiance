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
};

export default nextConfig;
