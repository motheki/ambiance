import { mock } from "bun:test";

type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/** A `fetch` mock accepted wherever `typeof fetch` is expected: Bun's `fetch`
 * type also carries `preconnect`, which a bare mock lacks. */
export const fetchMock = () => Object.assign(mock<Fetch>(), { preconnect: () => {} });
