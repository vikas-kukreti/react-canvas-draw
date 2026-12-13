import "@testing-library/jest-dom/vitest";
import { vi } from "vitest";

// jsdom does not implement canvas. Provide a tiny 2d-context stub so the
// canvas-heavy components can render in tests.
const noop = () => {};
const context = new Proxy(
  {},
  {
    get(target, prop) {
      if (prop === "measureText") return (text) => ({ width: String(text).length * 8 });
      if (prop === "canvas") return { width: 0, height: 0 };
      if (prop in target) return target[prop];
      return noop;
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
  }
);

if (typeof HTMLCanvasElement !== "undefined") {
  HTMLCanvasElement.prototype.getContext = vi.fn(() => context);
  HTMLCanvasElement.prototype.toDataURL = vi.fn(() => "data:image/png;base64,");
}

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

if (typeof Element !== "undefined" && !Element.prototype.setPointerCapture) {
  Element.prototype.setPointerCapture = noop;
  Element.prototype.releasePointerCapture = noop;
}
