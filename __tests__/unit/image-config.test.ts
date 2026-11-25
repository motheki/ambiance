import { describe, expect, test } from "bun:test";
import { hasRemoteMatch } from "next/dist/shared/lib/match-remote-pattern";
import nextConfig from "../../next.config";
import { getImgProps } from "next/dist/shared/lib/get-img-props";
import { imageConfigDefault, prepareImageConfig } from "next/dist/shared/lib/image-config";
import { EntityAvatar } from "../../src/components/nfl-shared";
import { ENTITY_IMAGE_SIZES } from "../../src/components/data/entity-image";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const allowed = (src: string) =>
  hasRemoteMatch([], nextConfig.images?.remotePatterns ?? [], new URL(src));

describe("NFL image optimization", () => {
  test.each([
    // Both URL forms occur in the imported NFL player headshots.
    "https://static.www.nfl.com/image/upload/f_auto,q_auto/league/qfhvjyssf0lwsh0kienp",
    "https://static.www.nfl.com/image/private/f_auto,q_auto/league/pjux0et0ewdenby6vwgu",
    "https://a.espncdn.com/i/headshots/nfl/players/full/4047646.png",
    "https://a.espncdn.com/i/teamlogos/nfl/500/tb.png",
    // College football logos and headshots as imported from sportsdataverse.
    "https://a.espncdn.com/i/teamlogos/ncaa/500/84.png",
    "https://a.espncdn.com/i/headshots/college-football/players/full/4837248.png",
  ])("allows the imported image URL %s", (src) => {
    expect(allowed(src)).toBe(true);
  });

  test("restricts optimization variants to fixed thumbnails and keeps the 24h TTL", () => {
    expect(nextConfig.images?.deviceSizes).toEqual([256]);
    expect(nextConfig.images?.imageSizes).toEqual([40, 80, 96, 128, 192]);
    expect(nextConfig.images?.qualities).toEqual([75]);
    expect(nextConfig.images?.formats).toEqual(["image/webp"]);
    expect(nextConfig.images?.minimumCacheTTL).toBe(86400);
  });

  test("fixed-size images bound widths and defer thumbnails while loading profile portraits eagerly", () => {
    const src = "https://a.espncdn.com/i/teamlogos/nfl/500/tb.png";
    const { props } = getImgProps(
      { src, alt: "Test", width: 40, height: 40, sizes: "40px", quality: 75 },
      {
        defaultLoader: ({ src, width, quality }) => `${src}?w=${width}&q=${quality}`,
        imgConf: prepareImageConfig(undefined, {
          ...imageConfigDefault,
          ...nextConfig.images,
        }),
      },
    );
    expect(props.srcSet?.split(", ")).toHaveLength(6);
    for (const width of [40, 80, 96, 128, 192, 256])
      expect(props.srcSet).toContain(`w=${width}&q=75`);
    for (const large of [false, true]) {
      const html = renderToStaticMarkup(h(EntityAvatar, { src, name: "Test", large }));
      expect(html).toContain(`loading="${large ? "eager" : "lazy"}"`);
      expect(html).toContain(`sizes="${large ? 96 : 40}px"`);
      expect(html).toContain(`width="${large ? 96 : 40}"`);
    }
    // Every size of the scale fits the configured variants at 2x.
    for (const px of Object.values(ENTITY_IMAGE_SIZES))
      expect(
        [...(nextConfig.images?.imageSizes ?? []), ...(nextConfig.images?.deviceSizes ?? [])].some(
          (width) => width >= px * 2,
        ),
      ).toBe(true);
  });

  test.each([
    "http://static.www.nfl.com/image/upload/league/photo",
    "https://static.www.nfl.com/unrelated/photo",
    "https://example.com/image/upload/league/photo",
    "https://a.espncdn.com/i/unrelated/photo.png",
    "https://a.espncdn.com/guid/9840c56b-7307-362b-9947-6ce6f5161ebd/logos/default.png",
    "https://cdn.collegefootballdata.com/logos/500/130.png",
  ])("rejects images outside the supported sources: %s", (src) => {
    expect(allowed(src)).toBe(false);
  });
});
