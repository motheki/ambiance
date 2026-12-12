import { expect, test } from "vite-plus/test";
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

test("box score landmarks name team and unit; every image beside a name is decorative", () => {
  const teams = [home, away].map((team) => ({ ...team, logo: image }));
  const stat = {
    QB: "passingYards",
    CB: "soloTackles",
    K: "fieldGoalsMade",
  } as const;
  const html = renderToStaticMarkup(
    h(NflGameProfile, {
      profile: {
        ...gameProfile,
        teams,
        playerStats: teams.flatMap((team) =>
          (["QB", "CB", "K"] as const).map((position) => ({
            player: {
              ...player,
              id: `${team.id}-${position}`,
              team: team.id,
              name: `${team.name} ${position}`,
              position,
              headshot: image,
            },
            metrics: [
              {
                category: "",
                key: stat[position],
                label: "",
                value: 3,
                displayValue: null,
              },
            ],
          })),
        ),
      },
    }),
  );
  const labels = [...html.matchAll(/<section\b[^>]*aria-label="([^"]+)"/g)].map(
    (match) => match[1],
  );
  expect(new Set(labels).size).toBe(labels.length);
  // Both teams' box scores are in the page; the switch only shows one at a time.
  for (const team of teams) {
    for (const unit of ["Offense", "Defense", "Special teams"])
      expect(labels).toContain(`${team.name} ${unit}`);
    expect(html).toContain(`${team.name} QB`);
  }
  expect(html).toMatch(/<div hidden=""[^>]*>/);
  const avatars = [...html.matchAll(/<span\b[^>]*data-slot="entity-image"[^>]*>/g)];
  expect(avatars.length).toBeGreaterThan(0);
  for (const [avatar] of avatars) {
    expect(avatar).toContain('aria-hidden="true"');
    expect(avatar).not.toContain("aria-label");
  }
  for (const [img] of html.matchAll(/<img\b[^>]*>/g)) expect(img).toContain('alt=""');
  // The score has one accessible reading with both teams.
  expect(html).toContain('aria-label="TEST Away Club 14, TEST Home Club 24"');
});
