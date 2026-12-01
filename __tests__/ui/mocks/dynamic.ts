/** Lazily loaded charts render nothing. Import before any component. */
import { mock } from "bun:test";

mock.module("next/dynamic", () => ({ default: () => () => null }));
