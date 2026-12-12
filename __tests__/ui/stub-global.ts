import { afterEach } from "vite-plus/test";

const stubbed = new Map<string, PropertyDescriptor | undefined>();

/** Replace a global for one test; the original returns after the test. */
export function stubGlobal(name: string, value: unknown) {
  if (!stubbed.has(name)) stubbed.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

afterEach(() => {
  for (const [name, original] of stubbed) {
    if (original) Object.defineProperty(globalThis, name, original);
    else delete (globalThis as Record<string, unknown>)[name];
  }
  stubbed.clear();
});
