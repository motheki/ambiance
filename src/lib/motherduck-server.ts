import "server-only";
import { createMotherDuck } from "./motherduck";

export { isConfigured } from "./motherduck";
export const motherduck = createMotherDuck();
