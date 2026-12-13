// @vitest-environment node
import { describe, it, expect, afterAll } from "vitest";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const roomsDir = mkdtempSync(path.join(tmpdir(), "sdc-persist-"));
process.env.ROOMS_DIR = roomsDir;

const { rooms, saveRoom, loadRoom, roomFile } = require("./index.js");

const rect = {
  id: "r1",
  type: "rect",
  x: 1,
  y: 2,
  w: 30,
  h: 40,
  stroke: "#1f2328",
  sw: 2,
  fill: null,
  fs: 16,
  text: "API",
  head: 0,
  headStart: false,
  route: "straight",
};

const comment = {
  id: "c1",
  x: 5,
  y: 6,
  text: "Why?",
  author: "Ada",
  color: "#2f6fed",
  created: 1,
  resolved: false,
  replies: [{ id: "r1", text: "Because.", author: "Grace", color: "#29a383", created: 2 }],
};

afterAll(() => {
  rmSync(roomsDir, { recursive: true, force: true });
});

describe("room persistence", () => {
  it("round-trips a room through disk", () => {
    saveRoom("room-1", { rev: 7, doc: [rect], comments: [comment] });
    rooms.clear();

    const loaded = loadRoom("room-1");
    expect(loaded).not.toBeNull();
    expect(loaded.rev).toBe(7);
    expect(loaded.doc).toHaveLength(1);
    expect(loaded.doc[0]).toMatchObject({ id: "r1", text: "API" });
    expect(loaded.comments).toHaveLength(1);
    expect(loaded.comments[0].replies).toHaveLength(1);
  });

  it("sanitises persisted objects and comments", () => {
    saveRoom("room-2", {
      rev: 1,
      doc: [{ ...rect, id: "bad", type: "script" }],
      comments: [{ ...comment, text: "" }],
    });
    const loaded = loadRoom("room-2");
    expect(loaded.doc).toEqual([]);
    expect(loaded.comments).toEqual([]);
  });

  it("returns null for an unknown room and prevents path traversal", () => {
    expect(loadRoom("missing-room")).toBeNull();
    expect(roomFile("../../etc/passwd")).toMatch(/^.*[\\/][a-f0-9]{40}\.json$/);
    expect(roomFile("../../etc/passwd")).not.toContain("..");
  });
});
