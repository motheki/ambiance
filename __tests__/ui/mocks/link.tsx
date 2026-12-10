/** A plain anchor in place of next/link, exposing the prefetch setting it was
 * given. Import before any component. */
import { mock } from "bun:test";
import type { ComponentProps } from "react";

type LinkProps = ComponentProps<"a"> & { prefetch?: unknown };

mock.module("next/link", () => ({
  default: ({ prefetch, ...props }: LinkProps) => <a {...props} data-prefetch={String(prefetch)} />,
}));
