/*
 * Diagram Canvas sync server.
 *
 * Keeps the authoritative snapshot of each room, relays ops and presence,
 * and persists rooms to ./data/rooms so a restart does not lose diagrams.
 * In production (after `npm run build`) it also serves ./dist.
 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { WebSocketServer } = require("ws");
const {
  MAX_RAW_BYTES,
  MAX_OBJECTS,
  createRoom,
  applyOp,
  sanitizeObject,
  sanitizeComment,
} = require("./roomState");

const PORT = process.env.PORT || 8081;
const ROOMS_DIR = process.env.ROOMS_DIR || path.join(__dirname, "..", "data", "rooms");
const ROOM_TTL_MS = 1000 * 60 * 60 * 6; // empty rooms are dropped from memory after 6h
const MAX_MESSAGES_PER_SECOND = 500;

const rooms = new Map(); // roomId -> room state
const saveTimers = new Map();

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

/* ------------------------------ persistence ------------------------------ */

try {
  fs.mkdirSync(ROOMS_DIR, { recursive: true });
} catch (err) {
  console.error(`[rooms] could not create ${ROOMS_DIR}:`, err.message);
}

/** Stable, filesystem-safe filename for an arbitrary room id. */
const roomFile = (roomId) =>
  path.join(
    ROOMS_DIR,
    `${crypto.createHash("sha256").update(roomId).digest("hex").slice(0, 40)}.json`
  );

function saveRoom(roomId, room) {
  const file = roomFile(roomId);
  const tmp = `${file}.${process.pid}.tmp`;
  const payload = JSON.stringify({
    roomId,
    rev: room.rev,
    updated: Date.now(),
    doc: room.doc,
    comments: room.comments || [],
  });
  try {
    fs.writeFileSync(tmp, payload);
    fs.renameSync(tmp, file);
  } catch (err) {
    console.error(`[rooms] failed to save "${roomId}":`, err.message);
    try {
      fs.unlinkSync(tmp);
    } catch {
      /* ignore */
    }
  }
}

function scheduleSave(roomId, room) {
  if (saveTimers.has(roomId)) return;
  const timer = setTimeout(() => {
    saveTimers.delete(roomId);
    saveRoom(roomId, room);
  }, 400);
  timer.unref?.();
  saveTimers.set(roomId, timer);
}

function flushAll() {
  for (const timer of saveTimers.values()) clearTimeout(timer);
  saveTimers.clear();
  for (const [roomId, room] of rooms) {
    if (room.doc.length || room.comments?.length) saveRoom(roomId, room);
  }
}

function roomFromSnapshot(parsed) {
  if (!parsed || typeof parsed.roomId !== "string") return null;
  const room = createRoom();
  room.rev = Number.isFinite(parsed.rev) ? parsed.rev : 0;
  room.doc = Array.isArray(parsed.doc)
    ? parsed.doc.slice(0, MAX_OBJECTS).map(sanitizeObject).filter(Boolean)
    : [];
  room.comments = Array.isArray(parsed.comments)
    ? parsed.comments.map(sanitizeComment).filter(Boolean)
    : [];
  room.touched = Number.isFinite(parsed.updated) ? parsed.updated : Date.now();
  return room;
}

/** Load a single room from disk. Used when an idle room was dropped from memory. */
function loadRoom(roomId) {
  try {
    return roomFromSnapshot(JSON.parse(fs.readFileSync(roomFile(roomId), "utf8")));
  } catch {
    return null;
  }
}

function loadRooms() {
  let entries = [];
  try {
    entries = fs.readdirSync(ROOMS_DIR).filter((f) => f.endsWith(".json"));
  } catch {
    return;
  }
  for (const entry of entries) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(ROOMS_DIR, entry), "utf8"));
      const room = roomFromSnapshot(parsed);
      if (!room) continue;
      rooms.set(parsed.roomId, room);
    } catch (err) {
      console.error(`[rooms] failed to load ${entry}:`, err.message);
    }
  }
  if (entries.length) console.log(`[rooms] loaded ${rooms.size} room(s) from ${ROOMS_DIR}`);
}

loadRooms();

/* -------------------------------- http ---------------------------------- */

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);

  if (urlPath === "/healthz") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, uptime: process.uptime() }));
    return;
  }

  if (!staticAvailable) {
    res.writeHead(200, { "Content-Type": MIME[".txt"] });
    res.end(
      "Sync server is running (WS endpoint: /ws?room=<roomId>).\n" +
        "Run `npm run build` to serve the client from this port too.\n"
    );
    return;
  }

  let filePath = urlPath === "/" ? "/index.html" : urlPath;
  const resolved = path.normalize(path.join(staticRoot, filePath));
  if (!resolved.startsWith(staticRoot)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  fs.readFile(resolved, (err, data) => {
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
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Cache-Control": urlPath.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
    });
    res.end(data);
  });
});

/* ------------------------------- websocket ------------------------------- */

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

const peersInfo = (room, exceptId) =>
  [...room.peers.values()]
    .filter((p) => p.id !== exceptId)
    .map(({ id, name, color, selection, editing }) => ({ id, name, color, selection, editing }));

const rateLimited = (conn) => {
  const now = Date.now();
  if (!conn._windowStart || now - conn._windowStart > 1000) {
    conn._windowStart = now;
    conn._msgCount = 0;
  }
  conn._msgCount += 1;
  return conn._msgCount > MAX_MESSAGES_PER_SECOND;
};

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
    room = loadRoom(roomId) || createRoom();
    rooms.set(roomId, room);
    if (room.doc.length) console.log(`[rooms] restored "${roomId}" from disk on demand`);
  }
  room.touched = Date.now();
  room.peers.set(id, { conn, id, name, color, selection: [], editing: null });

  send(conn, {
    type: "init",
    yourId: id,
    doc: room.doc,
    comments: room.comments,
    rev: room.rev,
    peers: peersInfo(room, id),
  });
  broadcast(room, { type: "peer-joined", id, name, color }, id);

  conn.on("message", (raw) => {
    if (raw.length > MAX_RAW_BYTES) return;
    if (rateLimited(conn)) return;

    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    switch (msg.type) {
      case "op": {
        const result = applyOp(room, msg.op);
        if (!result.ok) {
          send(conn, { type: "op-rejected", error: result.error });
          return;
        }
        if (!result.changed) return;
        scheduleSave(roomId, room);
        broadcast(room, { type: "op", op: result.op, rev: room.rev, from: id }, null);
        break;
      }
      case "presence": {
        const peer = room.peers.get(id);
        if (!peer) return;
        peer.selection = Array.isArray(msg.selection)
          ? msg.selection.filter((x) => typeof x === "string").slice(0, 2000)
          : [];
        peer.editing = typeof msg.editing === "string" ? msg.editing.slice(0, 128) : null;
        broadcast(
          room,
          { type: "peer-presence", id, selection: peer.selection, editing: peer.editing },
          id
        );
        break;
      }
      case "cursor":
        broadcast(room, { type: "cursor", id, x: msg.x, y: msg.y }, id);
        break;
      case "reaction":
        broadcast(
          room,
          {
            type: "reaction",
            id,
            name,
            emoji: typeof msg.emoji === "string" ? msg.emoji.slice(0, 8) : "👍",
            x: Number.isFinite(msg.x) ? msg.x : null,
            y: Number.isFinite(msg.y) ? msg.y : null,
          },
          null
        );
        break;
      default:
        break;
    }
  });

  conn.on("close", () => {
    room.peers.delete(id);
    room.touched = Date.now();
    broadcast(room, { type: "peer-left", id }, null);
  });
});

// Cleanup empty rooms periodically (persisted data is kept).
setInterval(() => {
  const now = Date.now();
  for (const [roomId, room] of rooms) {
    if (room.peers.size === 0 && now - room.touched > ROOM_TTL_MS) {
      saveRoom(roomId, room);
      rooms.delete(roomId);
      console.log(`[rooms] dropped idle room "${roomId}" from memory`);
    }
  }
}, 1000 * 60 * 10).unref?.();

const shutdown = () => {
  flushAll();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.on("exit", () => {
  try {
    flushAll();
  } catch {
    /* ignore */
  }
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`Diagram canvas sync server`);
    console.log(`  ws endpoint : ws://localhost:${PORT}/ws?room=<roomId>`);
    console.log(`  rooms dir   : ${ROOMS_DIR}`);
    if (staticAvailable) {
      console.log(`  client      : http://localhost:${PORT}/ (serving ./dist)`);
    } else {
      console.log(`  run "npm run build" to serve the client from this port`);
    }
  });
}

module.exports = {
  server,
  wss,
  rooms,
  saveRoom,
  flushAll,
  loadRoom,
  loadRooms,
  scheduleSave,
  roomFile,
};
