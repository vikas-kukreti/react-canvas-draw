import { describe, it, expect } from "vitest";
import {
  mkObject,
  objectAt,
  objectsInRect,
  anchorFromPoint,
  resolveAnchor,
  computeResize,
  isArrow,
} from "./objects";

const rect = (props) => mkObject("rect", { x: 0, y: 0, w: 100, h: 50, ...props });

describe("object model", () => {
  it("creates objects with sane defaults", () => {
    const o = mkObject("rounded");
    expect(o.id).toBeTruthy();
    expect(o.type).toBe("rounded");
    expect(o.sw).toBe(2);
    expect(o.fill).toBeNull();
    expect(o.text).toBe("");
  });

  it("hit-tests the top-most shape", () => {
    const bottom = rect({ x: 0, y: 0 });
    const top = rect({ x: 20, y: 20 });
    const doc = [bottom, top];
    expect(objectAt(doc, 30, 30)).toBe(top);
    expect(objectAt(doc, 5, 5)).toBe(bottom);
    expect(objectAt(doc, 500, 500)).toBeNull();
  });

  it("glues arrow endpoints to shapes and resolves them live", () => {
    const box = rect({ x: 100, y: 100, w: 100, h: 50 });
    const doc = [box];
    const anchor = anchorFromPoint(doc, 150, 125);
    expect(anchor).toEqual({ id: box.id, fx: 0.5, fy: 0.5 });
    expect(resolveAnchor(anchor, doc)).toEqual([150, 125]);

    // shape moved -> anchor follows
    box.x += 50;
    expect(resolveAnchor(anchor, doc)).toEqual([200, 125]);
  });

  it("returns free anchors for empty space", () => {
    expect(anchorFromPoint([], 42, 24)).toEqual({ x: 42, y: 24 });
  });

  it("identifies arrows and lines", () => {
    expect(isArrow(mkObject("arrow"))).toBe(true);
    expect(isArrow(mkObject("line"))).toBe(true);
    expect(isArrow(mkObject("rect"))).toBe(false);
  });

  it("computes corner resizing with a minimum size", () => {
    const start = { x: 0, y: 0, w: 100, h: 50 };
    expect(computeResize("se", start, [100, 50], [150, 80])).toEqual({ x: 0, y: 0, w: 150, h: 80 });
    const tiny = computeResize("se", start, [100, 50], [-500, -500]);
    expect(tiny.w).toBeGreaterThanOrEqual(8);
    expect(tiny.h).toBeGreaterThanOrEqual(8);
  });

  it("finds objects intersecting a rubber-band rectangle", () => {
    const a = rect({ x: 0, y: 0 });
    const b = rect({ x: 300, y: 300 });
    expect(objectsInRect([a, b], { x: -10, y: -10, w: 40, h: 40 })).toEqual([a]);
    expect(objectsInRect([a, b], { x: -100, y: -100, w: 1000, h: 1000 })).toEqual([a, b]);
  });
});
