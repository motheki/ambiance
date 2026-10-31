import { describe, expect, test } from "bun:test";
import { hasRemoteMatch } from "next/dist/shared/lib/match-remote-pattern";
import nextConfig from "../../next.config";

const allowed = (src: string) =>
  hasRemoteMatch([], nextConfig.images?.remotePatterns ?? [], new URL(src));

describe("NFL image optimization", () => {
  test.each([
    // Both URL forms occur in the imported NFL player headshots.
    "https://static.www.nfl.com/image/upload/f_auto,q_auto/league/qfhvjyssf0lwsh0kienp",
    "https://static.www.nfl.com/image/private/f_auto,q_auto/league/pjux0et0ewdenby6vwgu",
    "https://a.espncdn.com/i/headshots/nfl/players/full/4047646.png",
    "https://a.espncdn.com/i/teamlogos/nfl/500/tb.png",
  ])("allows the imported image URL %s", (src) => {
    expect(allowed(src)).toBe(true);
  });

  test.each([
    "http://static.www.nfl.com/image/upload/league/photo",
    "https://static.www.nfl.com/unrelated/photo",
    "https://example.com/image/upload/league/photo",
    "https://a.espncdn.com/i/unrelated/photo.png",
  ])("rejects images outside the supported sources: %s", (src) => {
    expect(allowed(src)).toBe(false);
  });
});
