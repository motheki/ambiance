/** A plain anchor in place of next/link, exposing the prefetch setting it was
 * given. Import before any component. */
import { mock } from "bun:test";
import type { ComponentProps } from "react";

type LinkProps = ComponentProps<"a"> & { prefetch?: unknown; transitionTypes?: string[] };

mock.module("next/link", () => ({
  default: ({ prefetch, ...props }: LinkProps) => {
    const anchor = { ...props };
    delete anchor.transitionTypes;
    return <a {...anchor} data-prefetch={String(prefetch)} />;
  },
}));
