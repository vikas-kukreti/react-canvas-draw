/*
 * Collaboration client on top of plain WebSockets.
 *
 * Protocol (JSON over WS at /ws?room=&name=&color=):
 *   server -> client: init {yourId, doc, peers} | op {op, from} |
 *                     cursor {id,x,y} | peer-joined {id,name,color} |
 *                     peer-left {id}
 *   client -> server: op {op} | cursor {x,y}
 */
export const collab = {
  conn: null,
  status: "connecting",
  handlers: {},
  myId: null,
  roomId: null,
  retries: 0,
  closed: false,
};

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

export const connectCollab = ({ roomId, name, color, onInit, onOp, onCursor, onPeers, onStatus }) => {
  collab.roomId = roomId;
  collab.retried = false;
  collab.handlers = { name, color, onInit, onOp, onCursor, onPeers, onStatus };
  return open();
};

const open = () => {
  collab.closed = false;
  collab.conn = new WebSocket(wsUrl());

  collab.conn.onopen = () => {
    collab.retries = 0;
    collab.status = "connected";
    collab.handlers.onStatus?.(collab.status);
  };

  collab.conn.onmessage = (e) => {
    let msg;
    try {
      msg = JSON.parse(e.data);
    } catch {
      return;
    }
    const h = collab.handlers;
    switch (msg.type) {
      case "init":
        collab.myId = msg.yourId;
        h.onInit?.({ myId: msg.yourId, doc: msg.doc || [], peers: msg.peers || [], reconnect: collab.retried });
        if (h.onPeers) {
          h.onPeers(() => peerDiff(msg.peers || []));
        }
        break;
      case "op":
        if (msg.from !== collab.myId) h.onOp?.(msg.op, false);
        break;
      case "cursor":
        h.onCursor?.(msg.id, msg.x, msg.y);
        break;
      case "peer-joined":
        if (h.onPeers) {
          h.onPeers((peers) => ({
            ...peers,
            [msg.id]: { name: msg.name, color: msg.color, x: null, y: null },
          }));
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
      default:
        break;
    }
  };

  collab.conn.onclose = () => {
    if (collab.closed) return;
    collab.status = "reconnecting";
    collab.handlers.onStatus?.(collab.status);
    const delay = Math.min(1000 * 2 ** collab.retries++, 8000);
    setTimeout(() => {
      if (!collab.closed) {
        collab.retried = true;
        open();
      }
    }, delay);
  };

  collab.conn.onerror = () => {
    collab.status = "reconnecting";
    collab.handlers.onStatus?.(collab.status);
  };
};

collab.retried = false;

const peerDiff = (fresh) => {
  const map = {};
  for (const p of fresh) {
    map[p.id] = { name: p.name, color: p.color, x: null, y: null };
  }
  return map;
};

export const sendOp = (op) => {
  if (collab.conn?.readyState === WebSocket.OPEN) {
    collab.conn.send(JSON.stringify({ type: "op", op }));
  }
};

let lastCursor = 0;
export const sendCursor = (x, y) => {
  const now = performance.now();
  if (now - lastCursor < 50) return;
  lastCursor = now;
  if (collab.conn?.readyState === WebSocket.OPEN) {
    collab.conn.send(JSON.stringify({ type: "cursor", x, y }));
  }
};

export const closeCollab = () => {
  collab.closed = true;
  collab.conn?.close();
};
