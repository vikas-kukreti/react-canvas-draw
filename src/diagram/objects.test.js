import { describe, it, expect } from "vitest";
import {
  mkObject,
  objectAt,
  objectsInRect,
  anchorFromPoint,
  resolveAnchor,
  computeResize,
  isArrow,
  arrowPoints,
  exportSVG,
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

  it("resizes from every edge and corner", () => {
    const start = { x: 0, y: 0, w: 100, h: 50 };
    expect(computeResize("nw", start, [0, 0], [10, 20])).toEqual({ x: 10, y: 20, w: 90, h: 30 });
    expect(computeResize("n", start, [50, 0], [50, 20])).toEqual({ x: 0, y: 20, w: 100, h: 30 });
    expect(computeResize("e", start, [100, 25], [140, 25])).toEqual({ x: 0, y: 0, w: 140, h: 50 });
    expect(computeResize("w", start, [0, 25], [20, 25])).toEqual({ x: 20, y: 0, w: 80, h: 50 });
    expect(computeResize("s", start, [50, 50], [50, 80])).toEqual({ x: 0, y: 0, w: 100, h: 80 });
    expect(computeResize("ne", start, [100, 0], [120, 10])).toEqual({ x: 0, y: 10, w: 120, h: 40 });
    expect(computeResize("sw", start, [0, 50], [-20, 70])).toEqual({ x: -20, y: 0, w: 120, h: 70 });
  });

  it("finds objects intersecting a rubber-band rectangle", () => {
    const a = rect({ x: 0, y: 0 });
    const b = rect({ x: 300, y: 300 });
    expect(objectsInRect([a, b], { x: -10, y: -10, w: 40, h: 40 })).toEqual([a]);
    expect(objectsInRect([a, b], { x: -100, y: -100, w: 1000, h: 1000 })).toEqual([a, b]);
  });

  it("clips attached arrows to the shape border", () => {
    const a = rect({ x: 0, y: 0, w: 100, h: 50 });
    const b = rect({ x: 300, y: 0, w: 100, h: 50 });
    const arrow = mkObject("arrow", {
      from: { id: a.id, fx: 0.5, fy: 0.5 },
      to: { id: b.id, fx: 0.5, fy: 0.5 },
      head: 1,
    });
    const points = arrowPoints(arrow, [a, b]);
    expect(points[0]).toEqual([100, 25]);
    expect(points[points.length - 1]).toEqual([300, 25]);
  });

  it("builds orthogonal routes for elbow connectors", () => {
    const arrow = mkObject("arrow", {
      route: "elbow",
      from: { x: 0, y: 0 },
      to: { x: 100, y: 50 },
    });
    const points = arrowPoints(arrow, []);
    expect(points).toEqual([
      [0, 0],
      [50, 0],
      [50, 50],
      [100, 50],
    ]);
  });

  it("exports shapes, text, connectors and labels as SVG", () => {
    const a = rect({ x: 0, y: 0, w: 100, h: 50, text: "API" });
    const b = rect({ x: 300, y: 0, w: 100, h: 50 });
    const arrow = mkObject("arrow", {
      from: { id: a.id, fx: 0.5, fy: 0.5 },
      to: { id: b.id, fx: 0.5, fy: 0.5 },
      head: 1,
      dash: "6 4",
      label: "calls",
    });
    const svg = exportSVG([a, b, arrow]);
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain("<rect");
    expect(svg).toContain(">API</text>");
    expect(svg).toContain("calls");
    expect(svg).toContain('stroke-dasharray="6 4"');
  });

  it("keeps text readable on dark exports and light fills", () => {
    const plain = rect({ x: 0, y: 0, text: "Dark" });
    const filled = rect({ x: 0, y: 80, text: "Light", fill: "#dbeafe" });
    const svg = exportSVG([plain, filled], { background: "#15171c", dark: true });

    const darkText = svg.match(/<text[^>]*>Dark<\/text>/)?.[0] || "";
    const lightText = svg.match(/<text[^>]*>Light<\/text>/)?.[0] || "";
    expect(darkText).toContain('fill="#e7e9ee"');
    expect(lightText).toContain('fill="#1f2328"');
  });
});
