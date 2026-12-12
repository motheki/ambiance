/** Lazily loaded charts render nothing. Import before any component. */
import { vi } from "vite-plus/test";

vi.doMock("next/dynamic", () => ({ default: () => () => null }));
