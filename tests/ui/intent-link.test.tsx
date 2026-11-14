import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import type { ComponentProps } from "react";
import { IntentLink } from "../../src/components/intent-link";

vi.mock("next/link", () => ({
  default: ({
    prefetch,
    ...props
  }: ComponentProps<"a"> & { prefetch: string | boolean }) => (
    <a {...props} data-prefetch={String(prefetch)} />
  ),
}));

for (const event of ["mouseEnter", "focus", "touchStart"] as const) {
  test(`${event} prefetches profile data while untouched links only prefetch the shell`, () => {
    render(
      <>
        <IntentLink href="/players/one">Player one</IntentLink>
        <IntentLink href="/players/two">Player two</IntentLink>
      </>,
    );
    const link = screen.getByRole("link", { name: "Player one" });
    expect(link.getAttribute("data-prefetch")).toBe("auto");
    fireEvent[event](link);
    expect(link.getAttribute("data-prefetch")).toBe("true");
    expect(
      screen
        .getByRole("link", { name: "Player two" })
        .getAttribute("data-prefetch"),
    ).toBe("auto");
  });
}
