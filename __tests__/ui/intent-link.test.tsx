import "./mocks/link";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vite-plus/test";
import { IntentLink } from "../../src/components/intent-link";

for (const event of ["mouseEnter", "focus", "touchStart"] as const) {
  test(`${event} prefetches the page while untouched links fetch nothing`, () => {
    render(
      <>
        <IntentLink href="/players/one">Player one</IntentLink>
        <IntentLink href="/players/two">Player two</IntentLink>
      </>,
    );
    const link = screen.getByRole("link", { name: "Player one" });
    expect(link.getAttribute("data-prefetch")).toBe("false");
    fireEvent[event](link);
    expect(link.getAttribute("data-prefetch")).toBe("true");
    expect(screen.getByRole("link", { name: "Player two" }).getAttribute("data-prefetch")).toBe(
      "false",
    );
  });
}
