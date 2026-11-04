/*
 * Diagram Canvas sync server.
 *
 * Keeps the authoritative snapshot of each room in memory and relays
 * user ops (add/update/delete/clear/restore) to every other peer in
 * the room. Also relays cursor position updates for presence.
 *
 * In production (after `npm run build`) it also serves the static
 * client from ./dist on the same port, so one process is enough.
 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 8081;
const MAX_RAW_BYTES = 512 * 1024; // per message
const MAX_OBJECTS = 5000; // per room
const ROOM_TTL_MS = 1000 * 60 * 60 * 6; // empty rooms are dropped after 6h

const rooms = new Map(); // roomId -> room state

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json",
  ".webmanifest": "application/manifest+json",
};

const staticRoot = path.join(__dirname, "..", "dist");
let staticAvailable = fs.existsSync(staticRoot);

const server = http.createServer((req, res) => {
  if (!staticAvailable) {
    res.writeHead(200, { "Content-Type": MIME[".txt"] });
    res.end(
      "Sync server is running (WS endpoint: /ws?room=<roomId>).\n" +
        "Run `npm run build` to serve the client from this port too.\n"
    );
    return;
  }
  let urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
  if (urlPath === "/") urlPath = "/index.html";
  const filePath = path.normalize(path.join(staticRoot, urlPath));
  if (!filePath.startsWith(staticRoot)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      // SPA fallback
      fs.readFile(path.join(staticRoot, "index.html"), (err2, index) => {
        if (err2) {
          res.writeHead(404);
          res.end("Not found");
        } else {
          res.writeHead(200, { "Content-Type": MIME[".html"] });
          res.end(index);
        }
      });
      return;
    }
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream",
      "Cache-Control": urlPath.startsWith("/static/") ? "public, max-age=31536000" : "no-cache",
    });
    res.end(data);
  });
});

const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_RAW_BYTES });

server.on("upgrade", (req, socket, head) => {
  const { pathname } = new URL(req.url, "http://localhost");
  if (pathname === "/ws") {
    wss.handleUpgrade(req, socket, head, (conn) => {
      wss.emit("connection", conn, req);
    });
  } else {
    socket.destroy();
  }
});

const send = (conn, msg) => {
  if (conn.readyState === 1) {
    try {
      conn.send(JSON.stringify(msg));
    } catch {
      /* peer disappeared mid-send */
    }
  }
};

const broadcast = (room, msg, exceptId) => {
  for (const peer of room.peers.values()) {
    if (peer.id !== exceptId) send(peer.conn, msg);
  }
};

/** Applies an op to the authoritative room doc. Mirrors client logic. */
const applyOp = (room, op) => {
  const doc = room.doc;
  switch (op.type) {
    case "add":
    case "restore-partial":
      for (const obj of op.objects || []) {
        if (!doc.find((o) => o.id === obj.id)) doc.push(obj);
      }
      break;
    case "restore":
    case "clear":
      room.doc = Array.isArray(op.objects) ? op.objects.filter(Boolean) : [];
      break;
    case "update":
      for (const upd of op.updates || []) {
        const obj = doc.find((o) => o.id === upd.id);
        if (obj) Object.assign(obj, upd.props);
      }
      break;
    case "delete": {
      const ids = new Set(op.ids || []);
      room.doc = doc.filter((o) => !ids.has(o.id));
      break;
    }
    default:
      break;
  }
  return room.doc;
};

const peersInfo = (room, exceptId) =>
  [...room.peers.values()]
    .filter((p) => p.id !== exceptId)
    .map(({ id, name, color }) => ({ id, name, color }));

wss.on("connection", (conn, req) => {
  const params = new URL(req.url, "http://localhost").searchParams;
  const roomId = (params.get("room") || "default").slice(0, 64);
  const name = (params.get("name") || "Guest").slice(0, 24);
  const color = /^#[0-9a-fA-F]{3,8}$/.test(params.get("color") || "")
    ? params.get("color")
    : "#4cb2ff";
  const id = crypto.randomUUID();

  let room = rooms.get(roomId);
  if (!room) {
    room = { doc: [], peers: new Map(), touched: Date.now() };
    rooms.set(roomId, room);
  }
  room.touched = Date.now();
  room.peers.set(id, { conn, id, name, color });

  send(conn, {
    type: "init",
    yourId: id,
    doc: room.doc,
    peers: peersInfo(room, id),
  });
  broadcast(room, { type: "peer-joined", id, name, color }, id);

  conn.on("message", (raw) => {
    if (raw.length > MAX_RAW_BYTES) return;
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    switch (msg.type) {
      case "op": {
        const op = msg.op;
        if (!op || typeof op.type !== "string") return;
        applyOp(room, op);
        room.touched = Date.now();
        broadcast(room, { type: "op", op, from: id }, null);
        break;
      }
      case "cursor":
        broadcast(
          room,
          { type: "cursor", id, x: msg.x, y: msg.y },
          id
        );
        break;
      default:
        break;
    }
  });

  conn.on("close", () => {
    room.peers.delete(id);
    broadcast(room, { type: "peer-left", id }, null);
    if (room.peers.size === 0) room.touched = Date.now();
  });
});

// Cleanup empty rooms periodically.
setInterval(() => {
  const now = Date.now();
  for (const [roomId, room] of rooms) {
    if (room.peers.size === 0 && now - room.touched > ROOM_TTL_MS) {
      rooms.delete(roomId);
      console.log(`[rooms] dropped idle room "${roomId}"`);
    }
  }
}, 1000 * 60 * 10);

server.listen(PORT, () => {
  console.log(`Diagram canvas sync server`);
  console.log(`  ws endpoint : ws://localhost:${PORT}/ws?room=<roomId>`);
  if (staticAvailable) {
    console.log(`  client      : http://localhost:${PORT}/ (serving ./dist)`);
  } else {
    console.log(`  run "npm run build" to serve the client from this port`);
  }
});
