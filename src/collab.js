/*
 * Collaboration client on top of plain WebSockets.
 *
 * Protocol (JSON over WS at /ws?room=&name=&color=):
 *   server -> client: init {yourId, doc, comments, rev, peers} | op {op, rev} |
 *                     cursor {id,x,y} | peer-joined | peer-left |
 *                     peer-presence {id,selection,editing} | reaction | op-rejected
 *   client -> server: op {op} | cursor {x,y} | presence {selection,editing} |
 *                     reaction {emoji,x,y}
 *
 * Ops issued while the socket is down are queued and replayed after the next
 * init snapshot, so edits made during a reconnect are not silently lost.
 */
export const collab = {
  conn: null,
  status: "connecting",
  handlers: {},
  myId: null,
  roomId: null,
  rev: 0,
  retries: 0,
  closed: false,
  pending: [],
};

const MAX_PENDING_OPS = 300;
const STATIC_DEMO = import.meta.env.VITE_STATIC_DEMO === "1";

const WS_URL =
  import.meta.env.VITE_WS_URL ||
  `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}/ws`;

const wsUrl = () => {
  const q = new URLSearchParams({
    room: collab.roomId || "",
    name: collab.handlers.name || "Guest",
    color: collab.handlers.color || "#4cb2ff",
  });
  return `${WS_URL}?${q}`;
};

export const connectCollab = ({ roomId, name, color, onInit, onOp, onCursor, onPeers, onStatus, onReaction, onRejected }) => {
  if (collab.conn) {
    const prev = collab.conn;
    collab.conn = null;
    try {
      prev.close();
    } catch {
      /* noop */
    }
  }
  collab.roomId = roomId;
  collab.retried = false;
  collab.rev = 0;
  collab.pending = [];
  collab.handlers = { name, color, onInit, onOp, onCursor, onPeers, onStatus, onReaction, onRejected };
  return open();
};

const open = () => {
  collab.closed = false;
  const socket = new WebSocket(wsUrl());
  collab.conn = socket;
  // Any handler from a superseded socket must be inert. Checking against the
  // current socket also prevents a late `close` from an old connection (e.g.
  // after a display-name change) from spawning a competing reconnect.
  const isCurrent = () => collab.conn === socket;

  socket.onopen = () => {
    if (!isCurrent()) return;
    collab.retries = 0;
    collab.status = "connected";
    collab.handlers.onStatus?.(collab.status);
  };

  socket.onmessage = (e) => {
    if (!isCurrent()) return;
    let msg;
    try {
      msg = JSON.parse(e.data);
    } catch {
      return;
    }
    const h = collab.handlers;
    switch (msg.type) {
      case "init": {
        collab.myId = msg.yourId;
        collab.rev = msg.rev || 0;
        const queued = collab.pending.splice(0);
        h.onInit?.({
          myId: msg.yourId,
          doc: msg.doc || [],
          comments: msg.comments || [],
          rev: msg.rev || 0,
          peers: msg.peers || [],
          reconnect: collab.retried,
          queuedOps: queued.length,
        });
        if (h.onPeers) h.onPeers(() => peerDiff(msg.peers || []));
        // Replay offline work on top of the server snapshot.
        for (const op of queued) {
          h.onOp?.(op);
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: "op", op }));
          }
        }
        break;
      }
      case "op":
        collab.rev = msg.rev || collab.rev;
        if (msg.from !== collab.myId) h.onOp?.(msg.op);
        break;
      case "cursor":
        h.onCursor?.(msg.id, msg.x, msg.y);
        break;
      case "peer-joined":
        if (h.onPeers) {
          h.onPeers((peers) => ({
            ...peers,
            [msg.id]: { name: msg.name, color: msg.color, x: null, y: null, selection: [], editing: null },
          }));
        }
        break;
      case "peer-presence":
        if (h.onPeers) {
          h.onPeers((peers) => {
            const prev = peers[msg.id];
            if (!prev) return peers;
            return {
              ...peers,
              [msg.id]: { ...prev, selection: msg.selection || [], editing: msg.editing || null },
            };
          });
        }
        break;
      case "peer-left":
        if (h.onPeers) {
          h.onPeers((peers) => {
            const next = { ...peers };
            delete next[msg.id];
            return next;
          });
        }
        break;
      case "reaction":
        h.onReaction?.(msg);
        break;
      case "op-rejected":
        h.onRejected?.(msg.error);
        break;
      default:
        break;
    }
  };

  socket.onclose = () => {
    if (!isCurrent() || collab.closed) return;
    collab.status = "reconnecting";
    collab.handlers.onStatus?.(collab.status);
    const delay = Math.min(1000 * 2 ** collab.retries++, 8000);
    setTimeout(() => {
      if (!collab.closed && isCurrent()) {
        collab.retried = true;
        open();
      }
    }, delay);
  };

  socket.onerror = () => {
    if (!isCurrent()) return;
    collab.status = "reconnecting";
    collab.handlers.onStatus?.(collab.status);
  };
};

collab.retried = false;

const peerDiff = (fresh) => {
  const map = {};
  for (const p of fresh) {
    map[p.id] = {
      name: p.name,
      color: p.color,
      x: null,
      y: null,
      selection: p.selection || [],
      editing: p.editing || null,
    };
  }
  return map;
};

export const sendOp = (op) => {
  if (STATIC_DEMO || collab.closed) return;
  if (collab.conn?.readyState === WebSocket.OPEN) {
    collab.conn.send(JSON.stringify({ type: "op", op }));
    return;
  }
  collab.pending.push(op);
  if (collab.pending.length > MAX_PENDING_OPS) collab.pending.shift();
};

export const sendPresence = (selection, editing) => {
  if (collab.conn?.readyState === WebSocket.OPEN) {
    collab.conn.send(JSON.stringify({ type: "presence", selection, editing }));
  }
};

export const sendReaction = (emoji, x, y) => {
  if (collab.conn?.readyState === WebSocket.OPEN) {
    collab.conn.send(JSON.stringify({ type: "reaction", emoji, x, y }));
  }
};

let lastCursor = 0;
export const sendCursor = (x, y) => {
  if (collab.conn?.readyState !== WebSocket.OPEN) return;
  const now = performance.now();
  if (now - lastCursor < 50) return;
  lastCursor = now;
  collab.conn.send(JSON.stringify({ type: "cursor", x, y }));
};

export const closeCollab = () => {
  collab.closed = true;
  collab.pending = [];
  const conn = collab.conn;
  // Detach first so a late close/error from this socket is ignored.
  collab.conn = null;
  try {
    conn?.close();
  } catch {
    /* noop */
  }
};
