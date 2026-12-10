/** Browser document for the UI tests, loaded with `bun test --preload` (see the
 * test:ui script). Bun has no DOM environment setting, and an import in the
 * test file is too late: @testing-library/react and the component libraries
 * read `document` while they are evaluated. */
import { afterEach } from "bun:test";
import { JSDOM } from "jsdom";

declare global {
  var __UI_SDK_STRICT__: boolean | undefined;
}

const { window: page } = new JSDOM("<!doctype html>", {
  url: "http://localhost:3000",
  pretendToBeVisual: true,
});
const source = page as unknown as Record<string, unknown>;
const target = globalThis as unknown as Record<string, unknown>;
// Bun's own event classes cannot be dispatched on jsdom nodes, so the page's replace them.
const replaced = new Set([
  "Event",
  "EventTarget",
  "CustomEvent",
  "MessageEvent",
  "ErrorEvent",
  "CloseEvent",
  "navigator",
]);
const overrides = new Map<string, unknown>();
for (const key of Object.getOwnPropertyNames(page)) {
  if (key in target && !replaced.has(key)) continue;
  const value = source[key];
  // Window methods such as addEventListener must keep the page as their receiver.
  const bound =
    typeof value === "function" && key[0] !== key[0].toUpperCase() ? value.bind(page) : null;
  Object.defineProperty(target, key, {
    configurable: true,
    get: () => (overrides.has(key) ? overrides.get(key) : (bound ?? source[key])),
    set: (next) => void overrides.set(key, next),
  });
}
for (const key of ["window", "self", "top", "parent"]) target[key] = globalThis;
Object.defineProperty(document, "defaultView", { configurable: true, get: () => globalThis });

// jsdom's listeners accept only the page's AbortSignal; components pass Bun's.
const listen = page.EventTarget.prototype.addEventListener;
page.EventTarget.prototype.addEventListener = function (type, listener, options) {
  if (typeof options !== "object" || options === null || options.signal == null)
    return listen.call(this, type, listener, options);
  const { signal, ...rest } = options;
  if (signal.aborted) return;
  listen.call(this, type, listener, rest);
  signal.addEventListener("abort", () => this.removeEventListener(type, listener, rest), {
    once: true,
  });
};

globalThis.__UI_SDK_STRICT__ = true;
HTMLElement.prototype.showPopover = function () {};
HTMLElement.prototype.hidePopover = function () {};
Element.prototype.getAnimations = () => [];
Element.prototype.scrollIntoView = function () {};
Element.prototype.checkVisibility = () => true;
Element.prototype.getClientRects = () => [] as unknown as DOMRectList;
document.elementFromPoint = () => null;
document.elementsFromPoint = () => [];
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
document.head.appendChild(
  Object.assign(document.createElement("style"), {
    textContent: "[popover] { display: block !important }",
  }),
);

// Loaded here, not imported above: it must be evaluated after the document exists.
const { cleanup } = await import("@testing-library/react");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(cleanup);
