import { expect, test } from "bun:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EntityAvatar } from "../../src/components/nfl-shared";
import { NflGameProfile } from "../../src/components/nfl-game-profile";
import { away, gameProfile, home, player } from "../fixtures/ui/football";

const image = "https://a.espncdn.com/i/teamlogos/nfl/500/tb.png";

for (const src of [null, image]) {
  test(`default avatar has one accessible image name with src=${src}`, () => {
    const html = renderToStaticMarkup(
      h(EntityAvatar, { name: "Test Avatar", src }),
    );
    // The wrapper keeps its name while the image loads or fails.
    expect(html.match(/role="img"/g)).toHaveLength(1);
    expect(html.match(/aria-label="Test Avatar"/g)).toHaveLength(1);
    const fallback = html.match(
      /<span\b[^>]*data-slot="avatar-fallback"[^>]*>/,
    )?.[0];
    expect(fallback).toContain('aria-hidden="true"');
    expect(fallback).not.toContain("aria-label");
    if (src) expect(html).toMatch(/<img\b[^>]*alt=""/);
  });

  test(`decorative avatar hides both image and initials with src=${src}`, () => {
    const html = renderToStaticMarkup(
      h(EntityAvatar, { name: "Test Avatar", src, decorative: true }),
    );
    const avatar = html.match(/<span\b[^>]*data-slot="avatar"[^>]*>/)?.[0];
    expect(avatar).toContain('aria-hidden="true"');
    expect(html).not.toContain("aria-label");
    expect(html).not.toContain('role="img"');
    if (src) expect(html).toMatch(/<img\b[^>]*alt=""/);
  });
}

test("game roster landmarks include their team and adjacent names are not repeated by avatars", () => {
  const teams = [home, away].map((team) => ({ ...team, logo: image }));
  const html = renderToStaticMarkup(
    h(NflGameProfile, {
      profile: {
        ...gameProfile,
        teams,
        playerStats: teams.flatMap((team) =>
          ["QB", "CB", "K"].map((position) => ({
            player: {
              ...player,
              id: `${team.id}-${position}`,
              team: team.id,
              name: `${team.name} ${position}`,
              position,
              headshot: image,
            },
            metrics: [],
          })),
        ),
      },
    }),
  );
  const labels = [...html.matchAll(/<section\b[^>]*aria-label="([^"]+)"/g)].map(
    (match) => match[1],
  );
  expect(new Set(labels).size).toBe(labels.length);
  for (const team of teams) {
    for (const unit of ["Offense", "Defense", "Special teams"])
      expect(labels).toContain(`${team.name} ${unit}`);
    expect(html).toContain(`<h2>${team.name}</h2>`);
    expect(html).toContain(`<h3>${team.name}</h3>`);
  }
  const avatars = [...html.matchAll(/<span\b[^>]*data-slot="avatar"[^>]*>/g)];
  expect(avatars).toHaveLength(10);
  for (const [avatar] of avatars) {
    expect(avatar).toContain('aria-hidden="true"');
    expect(avatar).not.toContain("aria-label");
  }
  for (const [img] of html.matchAll(/<img\b[^>]*>/g))
    expect(img).toContain('alt=""');
});
