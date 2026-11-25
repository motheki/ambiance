import { expect, test } from "bun:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EntityAvatar } from "../../src/components/nfl-shared";
import { NflGameProfile } from "../../src/components/nfl-game-profile";
import { away, gameProfile, home, player } from "../fixtures/ui/football";

const image = "https://a.espncdn.com/i/teamlogos/nfl/500/tb.png";

for (const src of [null, image]) {
  test(`default avatar has one accessible image name with src=${src}`, () => {
    const html = renderToStaticMarkup(h(EntityAvatar, { name: "Test Avatar", src }));
    // The box keeps its name while the image loads or fails; there are no initials.
    expect(html.match(/role="img"/g)).toHaveLength(1);
    expect(html.match(/aria-label="Test Avatar"/g)).toHaveLength(1);
    expect(html).not.toContain(">TA<");
    if (src) expect(html).toMatch(/<img\b[^>]*alt=""/);
    else expect(html).toContain('data-state="empty"');
  });

  test(`decorative avatar hides the image with src=${src}`, () => {
    const html = renderToStaticMarkup(
      h(EntityAvatar, { name: "Test Avatar", src, decorative: true }),
    );
    const avatar = html.match(/<span\b[^>]*data-slot="entity-image"[^>]*>/)?.[0];
    expect(avatar).toContain('aria-hidden="true"');
    expect(html).not.toContain("aria-label");
    expect(html).not.toContain('role="img"');
    if (src) expect(html).toMatch(/<img\b[^>]*alt=""/);
  });
}

test("logos are contained and headshots covered at fixed sizes from one scale", () => {
  const logo = renderToStaticMarkup(h(EntityAvatar, { name: "Club", src: image }));
  expect(logo).toContain('data-kind="logo"');
  expect(logo).toContain("width:40px;height:40px");
  const headshot = renderToStaticMarkup(
    h(EntityAvatar, {
      name: "Player",
      src: "https://a.espncdn.com/i/headshots/nfl/players/full/1.png",
      size: "sm",
    }),
  );
  expect(headshot).toContain('data-kind="headshot"');
  expect(headshot).toContain("width:28px;height:28px");
});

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
    expect(html).toMatch(new RegExp(`<h2[^>]*>${team.name}</h2>`));
    expect(html).toContain(`<h3>${team.name}</h3>`);
  }
  const avatars = [...html.matchAll(/<span\b[^>]*data-slot="entity-image"[^>]*>/g)];
  expect(avatars).toHaveLength(10);
  for (const [avatar] of avatars) {
    expect(avatar).toContain('aria-hidden="true"');
    expect(avatar).not.toContain("aria-label");
  }
  for (const [img] of html.matchAll(/<img\b[^>]*>/g)) expect(img).toContain('alt=""');
});
