import { describe, it, expect, vi, beforeEach } from "vitest";

class FakeWebSocket {
  static OPEN = 1;
  static instances = [];

  constructor(url) {
    this.url = url;
    this.readyState = 0;
    this.sent = [];
    FakeWebSocket.instances.push(this);
  }

  send(payload) {
    this.sent.push(JSON.parse(payload));
  }

  close() {
    this.readyState = 3;
    this.onclose?.();
  }

  open() {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.();
  }

  receive(msg) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
}

const load = async () => {
  vi.resetModules();
  const mod = await import("./collab");
  return mod;
};

describe("collaboration client", () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket);
  });

  it("queues offline ops and replays them after the init snapshot", async () => {
    const { connectCollab, sendOp } = await load();
    const onInit = vi.fn();
    const onOp = vi.fn();
    const onStatus = vi.fn();

    connectCollab({ roomId: "room", name: "Ada", color: "#2f6fed", onInit, onOp, onStatus });
    const ws = FakeWebSocket.instances.at(-1);
    expect(ws.url).toContain("room=room");
    expect(ws.url).toContain("name=Ada");

    const op = { type: "add", objects: [{ id: "a", type: "rect" }] };
    sendOp(op); // still connecting: must queue
    expect(ws.sent).toHaveLength(0);

    ws.open();
    expect(onStatus).toHaveBeenCalledWith("connected");

    ws.receive({ type: "init", yourId: "me", doc: [], rev: 3, peers: [] });
    expect(onInit).toHaveBeenCalledWith(
      expect.objectContaining({ doc: [], rev: 3, queuedOps: 1, reconnect: false })
    );
    expect(onOp).toHaveBeenCalledWith(op);
    expect(ws.sent).toEqual([{ type: "op", op }]);
  });

  it("sends presence, reactions and throttled cursors only while open", async () => {
    const { connectCollab, sendPresence, sendReaction, sendCursor } = await load();
    connectCollab({ roomId: "r", name: "Ada", color: "#2f6fed" });
    const ws = FakeWebSocket.instances.at(-1);

    sendPresence(["a"], "a");
    sendReaction("🎉", 1, 2);
    sendCursor(1, 2);
    expect(ws.sent).toHaveLength(0);

    ws.open();
    sendPresence(["a"], "a");
    sendReaction("🎉", 1, 2);
    sendCursor(1, 2);
    sendCursor(3, 4); // throttled (same frame)

    const types = ws.sent.map((m) => m.type);
    expect(types).toContain("presence");
    expect(types).toContain("reaction");
    expect(types.filter((t) => t === "cursor")).toHaveLength(1);
  });

  it("tracks remote cursor and presence updates and peer leaves", async () => {
    const { connectCollab } = await load();
    const onCursor = vi.fn();
    const onPeers = vi.fn((fn) => fn);
    connectCollab({ roomId: "r", name: "Ada", color: "#2f6fed", onCursor, onPeers });
    const ws = FakeWebSocket.instances.at(-1);
    ws.receive({ type: "init", yourId: "me", doc: [], rev: 0, peers: [{ id: "p1", name: "Grace", color: "#29a383" }] });

    onPeers.mockClear();
    ws.receive({ type: "cursor", id: "p1", x: 10, y: 20 });
    expect(onCursor).toHaveBeenCalledWith("p1", 10, 20);

    ws.receive({ type: "peer-presence", id: "p1", selection: ["a"], editing: "a" });
    const updater = onPeers.mock.calls.at(-1)[0];
    const next = updater({ p1: { name: "Grace", color: "#29a383", x: null, y: null } });
    expect(next.p1.selection).toEqual(["a"]);
    expect(next.p1.editing).toBe("a");

    ws.receive({ type: "peer-left", id: "p1" });
    const remove = onPeers.mock.calls.at(-1)[0];
    expect(remove({ p1: {} })).toEqual({});
  });

  it("ignores events from a superseded connection after reconnecting", async () => {
    const { connectCollab } = await load();
    const firstInit = vi.fn();
    const secondInit = vi.fn();

    connectCollab({ roomId: "r", name: "A", color: "#000", onInit: firstInit });
    const first = FakeWebSocket.instances.at(-1);

    connectCollab({ roomId: "r", name: "B", color: "#000", onInit: secondInit });
    const second = FakeWebSocket.instances.at(-1);
    expect(second).not.toBe(first);
    expect(first.readyState).toBe(3);

    // Even if the old socket emits late, its handlers must be inert.
    first.open();
    first.receive({ type: "init", yourId: "old", doc: [{ id: "stale" }], rev: 1, peers: [] });
    expect(firstInit).not.toHaveBeenCalled();

    second.open();
    second.receive({ type: "init", yourId: "new", doc: [], rev: 2, peers: [] });
    expect(secondInit).toHaveBeenCalledWith(
      expect.objectContaining({ myId: "new", doc: [], rev: 2 })
    );
  });
});
