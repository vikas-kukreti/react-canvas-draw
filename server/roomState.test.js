// @vitest-environment node
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  MAX_OBJECTS,
  sanitizeObject,
  sanitizeOp,
  sanitizeProps,
  createRoom,
  applyOp,
} = require("./roomState.js");

const rect = (props = {}) => ({
  id: "r1",
  type: "rect",
  x: 0,
  y: 0,
  w: 100,
  h: 50,
  stroke: "#1f2328",
  sw: 2,
  fill: null,
  ...props,
});

describe("room state validation", () => {
  it("keeps only known fields and valid values", () => {
    const clean = sanitizeObject({
      ...rect(),
      evil: "drop me",
      stroke: "javascript:alert(1)",
      sw: 9999,
      text: "hello",
    });
    expect(clean.evil).toBeUndefined();
    expect(clean.stroke).toBe("#1f2328");
    expect(clean.sw).toBe(64);
    expect(clean.text).toBe("hello");
  });

  it("rejects invalid object types and ids", () => {
    expect(sanitizeObject(rect({ type: "script" }))).toBeNull();
    expect(sanitizeObject(rect({ id: "" }))).toBeNull();
    expect(sanitizeObject(null)).toBeNull();
  });

  it("requires endpoints for arrows and points for pen", () => {
    expect(sanitizeObject({ ...rect(), type: "arrow" })).toBeNull();
    expect(
      sanitizeObject({ ...rect(), type: "arrow", from: { x: 0, y: 0 }, to: { x: 10, y: 10 } })
    ).toMatchObject({ type: "arrow", from: { x: 0, y: 0 } });
    expect(sanitizeObject({ ...rect(), type: "pen" })).toBeNull();
    expect(
      sanitizeObject({ ...rect(), type: "pen", points: [[0, 0], [1, 1]] })
    ).toMatchObject({ type: "pen", points: [[0, 0], [1, 1]] });
  });

  it("keeps connector styling and drops unknown route values", () => {
    const arrow = sanitizeObject({
      ...rect(),
      type: "arrow",
      from: { x: 0, y: 0 },
      to: { x: 10, y: 10 },
      route: "elbow",
      dash: "6 4",
      label: "calls",
      headStart: true,
    });
    expect(arrow).toMatchObject({ route: "elbow", dash: "6 4", label: "calls", headStart: true });
    expect(
      sanitizeObject({
        ...rect(),
        type: "arrow",
        from: { x: 0, y: 0 },
        to: { x: 10, y: 10 },
        route: "javascript:",
      }).route
    ).toBe("straight");
  });

  it("drops prototype-polluting update props", () => {
    const props = sanitizeProps(JSON.parse('{"__proto__":{"polluted":true},"x":5}'));
    expect(props).toEqual({ x: 5 });
    expect({}.polluted).toBeUndefined();
  });

  it("rejects unknown ops", () => {
    expect(sanitizeOp({ type: "dropDatabase" })).toBeNull();
    expect(sanitizeOp({ type: "delete", ids: [] })).toBeNull();
  });
});

describe("room ops", () => {
  it("adds, updates and deletes objects", () => {
    const room = createRoom();
    let result = applyOp(room, { type: "add", objects: [rect()] });
    expect(result.changed).toBe(true);
    expect(room.doc).toHaveLength(1);
    expect(room.rev).toBe(1);

    result = applyOp(room, { type: "update", updates: [{ id: "r1", props: { x: 40 } }] });
    expect(result.changed).toBe(true);
    expect(room.doc[0].x).toBe(40);

    result = applyOp(room, { type: "delete", ids: ["r1"] });
    expect(result.changed).toBe(true);
    expect(room.doc).toHaveLength(0);
  });

  it("is idempotent for duplicate adds", () => {
    const room = createRoom();
    applyOp(room, { type: "add", objects: [rect()] });
    const result = applyOp(room, { type: "add", objects: [rect()] });
    expect(result.changed).toBe(false);
    expect(room.doc).toHaveLength(1);
  });

  it("enforces the room object limit", () => {
    const room = createRoom();
    room.doc = Array.from({ length: MAX_OBJECTS }, (_, i) => rect({ id: `r${i}` }));
    const result = applyOp(room, { type: "add", objects: [rect({ id: "overflow" })] });
    expect(result.ok).toBe(false);
    expect(room.doc).toHaveLength(MAX_OBJECTS);
  });

  it("replaces the document with restore", () => {
    const room = createRoom();
    applyOp(room, { type: "add", objects: [rect()] });
    const result = applyOp(room, { type: "restore", objects: [rect({ id: "r2" })] });
    expect(result.changed).toBe(true);
    expect(room.doc.map((o) => o.id)).toEqual(["r2"]);
  });

  it("supports comment threads with replies and resolution", () => {
    const room = createRoom();
    const comment = {
      id: "c1",
      x: 10,
      y: 20,
      text: "Should this be replicated?",
      author: "Ada",
      color: "#2f6fed",
      created: 1,
    };
    expect(applyOp(room, { type: "comment-add", comment }).changed).toBe(true);
    expect(room.comments).toHaveLength(1);

    applyOp(room, {
      type: "comment-reply",
      threadId: "c1",
      reply: { id: "r1", text: "Yes, two replicas.", author: "Grace" },
    });
    expect(room.comments[0].replies).toHaveLength(1);

    applyOp(room, { type: "comment-resolve", threadId: "c1", resolved: true });
    expect(room.comments[0].resolved).toBe(true);

    applyOp(room, { type: "comment-delete", threadId: "c1" });
    expect(room.comments).toHaveLength(0);
  });

  it("rejects malformed comments", () => {
    const room = createRoom();
    expect(applyOp(room, { type: "comment-add", comment: { id: "c1", text: "hi" } }).ok).toBe(false);
    expect(applyOp(room, { type: "comment-add", comment: { id: "c1", x: 0, y: 0, text: "  " } }).ok).toBe(false);
  });
});
