import "./mocks/link";
import { act, render } from "@testing-library/react";
import { expect, test } from "bun:test";
import type { OrbitCards as OrbitCardsApi } from "../../src/components/hero/engine";
import type { OrbitDecks, OrbitItem } from "../../src/components/hero/deck";
import { StageContext } from "../../src/components/hero/hero-stage";
import { OrbitCards } from "../../src/components/hero/orbit-cards";
import { ORBIT_SEATS } from "../../src/components/hero/orbit";

const player = (league: "nfl" | "college", index: number): OrbitItem => ({
  kind: "player",
  key: `${league}:player:${index}`,
  league,
  href: `/${league}/players/synthetic-${index}`,
  name: `Synthetic ${league} ${index}`,
  image: null,
  imageKind: "logo",
  detail: "QB · SYN",
  stat: "Passing yards",
  value: String(1000 + index),
});
const chart = (league: "nfl" | "college"): OrbitItem => ({
  kind: "chart",
  key: `${league}:chart`,
  league,
  href: `/${league}/leaders`,
  title: `Sacks ${league}`,
  bars: [
    { name: "One", value: "12", share: 1 },
    { name: "Two", value: "6", share: 0.5 },
  ],
});
const nfl = [...Array.from({ length: 7 }, (_, index) => player("nfl", index)), chart("nfl")];
const college = [chart("college"), player("college", 0)];
const decks: OrbitDecks = { all: [...nfl, ...college], nfl, college };

function mount() {
  let api: OrbitCardsApi | null = null;
  const view = render(
    <StageContext value={{ attach: (cards) => void (api = cards) }}>
      <OrbitCards decks={decks} />
    </StageContext>,
  );
  const names = () =>
    [...view.container.querySelectorAll("[data-hero-seat]")].map(
      (seat) => seat.querySelector("a")?.getAttribute("href") ?? null,
    );
  return { view, names, api: () => api! };
}

test("the ring is decoration: hidden from assistive technology and out of the tab order", () => {
  const { view, names } = mount();
  const ring = view.container.querySelector(".hero-orbit")!;
  expect(ring.getAttribute("aria-hidden")).toBe("true");
  expect(names()).toHaveLength(ORBIT_SEATS.length);
  for (const link of ring.querySelectorAll("a")) expect(link.getAttribute("tabindex")).toBe("-1");
  expect(names()).toEqual(decks.all.slice(0, 6).map((item) => item.href));
});

test("a seat rounding the back of the ring is dealt the next card of the deck", () => {
  const { names, api } = mount();
  act(() => api().pass(2));
  expect(names()[2]).toBe(decks.all[6].href);
  act(() => api().pass(0));
  expect(names()[0]).toBe(decks.all[7].href);
  expect(names()[1]).toBe(decks.all[1].href);
});

test("a league's chapter deals that league's deck; a deck no larger than the ring stays put", () => {
  const { view, names, api } = mount();
  act(() => api().chapter("nfl", true));
  expect(names()).toEqual(nfl.slice(0, 6).map((item) => item.href));
  act(() => api().chapter("college", true));
  expect(names()).toEqual([
    "/college/leaders",
    "/college/players/synthetic-0",
    null,
    null,
    null,
    null,
  ]);
  act(() => api().pass(0));
  expect(names()[0]).toBe("/college/leaders");
  // A chart draws one bar per row, as wide as its share of the leader.
  const bars = [...view.container.querySelectorAll<HTMLElement>(".hero-bar-fill")];
  expect(bars.map((bar) => bar.style.width)).toEqual(["100%", "50%"]);
});

test("scrolling to a chapter fades the cards out before the new deck comes in", async () => {
  const { view, names, api } = mount();
  act(() => api().chapter("nfl", false));
  const ring = view.container.querySelector(".hero-orbit")!;
  expect(ring.hasAttribute("data-leaving")).toBe(true);
  expect(names()).toEqual(decks.all.slice(0, 6).map((item) => item.href));
  await act(() => new Promise((resolve) => setTimeout(resolve, 220)));
  expect(ring.hasAttribute("data-leaving")).toBe(false);
  expect(names()).toEqual(nfl.slice(0, 6).map((item) => item.href));
});
