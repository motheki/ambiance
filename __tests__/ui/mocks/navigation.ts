/** Import before any component: Bun applies a module mock only to modules
 * evaluated after it is registered. A test that does not read `push` must use
 * a bare `import "./mocks/navigation"`, since an import whose names are all
 * unused is dropped as type-only. */
import { mock } from "bun:test";

export const push = mock();
mock.module("next/navigation", () => ({ useRouter: () => ({ push }) }));
