import { vi } from "vite-plus/test";

type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/** A `fetch` mock, typed by the two arguments the backend passes. */
export const fetchMock = () => vi.fn<Fetch>();
