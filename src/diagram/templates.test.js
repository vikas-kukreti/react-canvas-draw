import { describe, it, expect } from "vitest";
import { TEMPLATES, buildTemplate } from "./templates";

describe("templates", () => {
  it("builds a coherent diagram for every template", () => {
    for (const template of TEMPLATES) {
      const objects = buildTemplate(template.id);
      expect(objects.length).toBeGreaterThan(0);
      const ids = new Set(objects.map((o) => o.id));
      expect(ids.size).toBe(objects.length);
      for (const object of objects) {
        if (object.type === "arrow") {
          expect(ids.has(object.from.id)).toBe(true);
          expect(ids.has(object.to.id)).toBe(true);
        }
      }
    }
  });

  it("returns an empty list for unknown templates", () => {
    expect(buildTemplate("nope")).toEqual([]);
  });
});
