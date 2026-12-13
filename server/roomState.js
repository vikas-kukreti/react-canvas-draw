/*
 * Pure room-state helpers: validation, sanitising and op application.
 *
 * Kept free of HTTP/WebSocket code so it can be unit-tested directly and
 * reused by the persistence layer.
 */

const MAX_RAW_BYTES = 512 * 1024; // per websocket message
const MAX_OBJECTS = 5000; // per room
const MAX_COMMENTS = 1000; // per room (used by the comments feature)
const MAX_OP_ITEMS = 5000;

const OBJECT_TYPES = new Set([
  "rect",
  "rounded",
  "ellipse",
  "diamond",
  "db",
  "text",
  "arrow",
  "line",
  "pen",
]);

const COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
const ROUTES = new Set(["straight", "elbow"]);

const isPlainObject = (v) =>
  !!v && typeof v === "object" && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const finite = (v, fallback = 0) => (Number.isFinite(v) ? v : fallback);
const color = (v, fallback) => (typeof v === "string" && COLOR_RE.test(v) ? v : fallback);

const limitText = (v, max = 20000) => (typeof v === "string" ? v.slice(0, max) : "");

function sanitizeAnchor(anchor) {
  if (!isPlainObject(anchor)) return null;
  if (typeof anchor.id === "string" && anchor.id.length > 0 && anchor.id.length <= 128) {
    return {
      id: anchor.id,
      fx: clamp(finite(anchor.fx, 0.5), -10, 10),
      fy: clamp(finite(anchor.fy, 0.5), -10, 10),
    };
  }
  if (Number.isFinite(anchor.x) && Number.isFinite(anchor.y)) {
    return { x: anchor.x, y: anchor.y };
  }
  return null;
}

function sanitizePoints(points) {
  if (!Array.isArray(points)) return null;
  const out = [];
  for (const p of points.slice(0, 20000)) {
    if (Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])) {
      out.push([p[0], p[1]]);
    }
  }
  return out.length ? out : null;
}

/**
 * Whitelist + validate the mutable props carried by an `update` op.
 * Unknown keys are dropped so a peer cannot pollute object prototypes or
 * smuggle arbitrary data into every other client.
 */
function sanitizeProps(props) {
  if (!isPlainObject(props)) return null;
  const out = {};
  if (Number.isFinite(props.x)) out.x = props.x;
  if (Number.isFinite(props.y)) out.y = props.y;
  if (Number.isFinite(props.w)) out.w = Math.max(0, props.w);
  if (Number.isFinite(props.h)) out.h = Math.max(0, props.h);
  if (typeof props.text === "string") out.text = limitText(props.text);
  if (Number.isFinite(props.fs)) out.fs = clamp(props.fs, 4, 200);
  if (typeof props.stroke === "string" && COLOR_RE.test(props.stroke)) out.stroke = props.stroke;
  if (props.fill === null) out.fill = null;
  else if (typeof props.fill === "string" && COLOR_RE.test(props.fill)) out.fill = props.fill;
  if (Number.isFinite(props.sw)) out.sw = clamp(props.sw, 0.5, 64);
  if (Number.isFinite(props.head)) out.head = props.head > 0 ? 1 : 0;
  if (typeof props.headStart === "boolean") out.headStart = props.headStart;
  if (typeof props.dash === "string") out.dash = props.dash.slice(0, 32);
  if (typeof props.route === "string" && ROUTES.has(props.route)) out.route = props.route;
  if (typeof props.label === "string") out.label = limitText(props.label, 2000);
  if (props.from !== undefined) {
    const from = sanitizeAnchor(props.from);
    if (from) out.from = from;
  }
  if (props.to !== undefined) {
    const to = sanitizeAnchor(props.to);
    if (to) out.to = to;
  }
  if (props.points !== undefined) {
    const points = sanitizePoints(props.points);
    if (points) out.points = points;
  }
  return out;
}

function sanitizeObject(obj) {
  if (!isPlainObject(obj)) return null;
  if (typeof obj.id !== "string" || obj.id.length === 0 || obj.id.length > 128) return null;
  if (!OBJECT_TYPES.has(obj.type)) return null;

  const out = {
    id: obj.id,
    type: obj.type,
    x: finite(obj.x),
    y: finite(obj.y),
    w: Math.max(0, finite(obj.w)),
    h: Math.max(0, finite(obj.h)),
    stroke: color(obj.stroke, "#1f2328"),
    sw: clamp(finite(obj.sw, 2), 0.5, 64),
    fill: obj.fill === null || obj.fill === undefined ? null : color(obj.fill, null),
    fs: clamp(finite(obj.fs, 16), 4, 200),
    text: limitText(obj.text),
    head: obj.head > 0 ? 1 : 0,
    headStart: obj.headStart === true,
    route: ROUTES.has(obj.route) ? obj.route : "straight",
  };
  if (typeof obj.dash === "string" && obj.dash) out.dash = obj.dash.slice(0, 32);
  if (typeof obj.label === "string" && obj.label) out.label = limitText(obj.label, 2000);

  if (obj.type === "arrow" || obj.type === "line") {
    const from = sanitizeAnchor(obj.from);
    const to = sanitizeAnchor(obj.to);
    if (!from || !to) return null;
    out.from = from;
    out.to = to;
  }
  if (obj.type === "pen") {
    const points = sanitizePoints(obj.points);
    if (!points) return null;
    out.points = points;
  }
  return out;
}

function sanitizeReply(reply) {
  if (!isPlainObject(reply)) return null;
  if (typeof reply.id !== "string" || reply.id.length === 0 || reply.id.length > 128) return null;
  if (typeof reply.text !== "string" || !reply.text.trim()) return null;
  return {
    id: reply.id,
    text: limitText(reply.text, 8000),
    author: limitText(reply.author, 48) || "Guest",
    color: color(reply.color, "#4cb2ff"),
    created: finite(reply.created, Date.now()),
  };
}

function sanitizeComment(comment) {
  if (!isPlainObject(comment)) return null;
  if (typeof comment.id !== "string" || comment.id.length === 0 || comment.id.length > 128) return null;
  if (typeof comment.text !== "string" || !comment.text.trim()) return null;
  if (!Number.isFinite(comment.x) || !Number.isFinite(comment.y)) return null;
  return {
    id: comment.id,
    x: comment.x,
    y: comment.y,
    text: limitText(comment.text, 8000),
    author: limitText(comment.author, 48) || "Guest",
    color: color(comment.color, "#4cb2ff"),
    created: finite(comment.created, Date.now()),
    resolved: comment.resolved === true,
    replies: Array.isArray(comment.replies)
      ? comment.replies.slice(0, 200).map(sanitizeReply).filter(Boolean)
      : [],
  };
}

function sanitizeOp(op) {
  if (!isPlainObject(op) || typeof op.type !== "string") return null;

  switch (op.type) {
    case "add": {
      if (!Array.isArray(op.objects) || op.objects.length === 0) return null;
      const objects = [];
      for (const o of op.objects.slice(0, MAX_OP_ITEMS)) {
        const clean = sanitizeObject(o);
        if (clean) objects.push(clean);
      }
      return objects.length ? { type: "add", objects } : null;
    }
    case "restore": {
      if (!Array.isArray(op.objects)) return null;
      if (op.objects.length > MAX_OBJECTS) return null;
      const objects = [];
      for (const o of op.objects) {
        const clean = sanitizeObject(o);
        if (clean) objects.push(clean);
      }
      return { type: "restore", objects };
    }
    case "update": {
      if (!Array.isArray(op.updates) || op.updates.length === 0) return null;
      const updates = [];
      for (const u of op.updates.slice(0, MAX_OP_ITEMS)) {
        if (!isPlainObject(u) || typeof u.id !== "string") continue;
        const props = sanitizeProps(u.props);
        if (props && Object.keys(props).length) updates.push({ id: u.id, props });
      }
      return updates.length ? { type: "update", updates } : null;
    }
    case "delete": {
      if (!Array.isArray(op.ids)) return null;
      const ids = op.ids.filter((id) => typeof id === "string" && id.length <= 128);
      return ids.length ? { type: "delete", ids: [...new Set(ids)] } : null;
    }
    case "comment-add": {
      const comment = sanitizeComment(op.comment);
      return comment ? { type: "comment-add", comment } : null;
    }
    case "comment-reply": {
      if (typeof op.threadId !== "string" || op.threadId.length > 128) return null;
      const reply = sanitizeReply(op.reply);
      return reply ? { type: "comment-reply", threadId: op.threadId, reply } : null;
    }
    case "comment-resolve": {
      if (typeof op.threadId !== "string" || op.threadId.length > 128) return null;
      return { type: "comment-resolve", threadId: op.threadId, resolved: op.resolved === true };
    }
    case "comment-delete": {
      if (typeof op.threadId !== "string" || op.threadId.length > 128) return null;
      return { type: "comment-delete", threadId: op.threadId };
    }
    default:
      return null;
  }
}

function createRoom() {
  return {
    doc: [],
    comments: [],
    rev: 0,
    peers: new Map(),
    touched: Date.now(),
  };
}

/**
 * Applies a sanitised op to a room. Mutates the room and returns a result
 * describing whether anything changed (so the caller can persist/broadcast).
 */
function applyOp(room, rawOp) {
  const op = sanitizeOp(rawOp);
  if (!op) return { ok: false, changed: false, error: "invalid op" };

  switch (op.type) {
    case "add": {
      const existing = new Set(room.doc.map((o) => o.id));
      const fresh = op.objects.filter((o) => !existing.has(o.id));
      if (room.doc.length + fresh.length > MAX_OBJECTS) {
        return { ok: false, changed: false, error: "room is full" };
      }
      for (const o of fresh) room.doc.push(o);
      if (!fresh.length) return { ok: true, changed: false };
      break;
    }
    case "restore": {
      room.doc = op.objects;
      break;
    }
    case "update": {
      let changed = false;
      for (const upd of op.updates) {
        const obj = room.doc.find((o) => o.id === upd.id);
        if (!obj) continue;
        Object.assign(obj, upd.props);
        changed = true;
      }
      if (!changed) return { ok: true, changed: false };
      break;
    }
    case "delete": {
      const ids = new Set(op.ids);
      const next = room.doc.filter((o) => !ids.has(o.id));
      if (next.length === room.doc.length) return { ok: true, changed: false };
      room.doc = next;
      break;
    }
    case "comment-add": {
      room.comments = room.comments || [];
      if (room.comments.length >= MAX_COMMENTS) {
        return { ok: false, changed: false, error: "too many comments" };
      }
      if (room.comments.some((c) => c.id === op.comment.id)) {
        return { ok: true, changed: false };
      }
      room.comments.push(op.comment);
      break;
    }
    case "comment-reply": {
      const thread = (room.comments || []).find((c) => c.id === op.threadId);
      if (!thread) return { ok: true, changed: false };
      thread.replies = thread.replies || [];
      if (thread.replies.length >= 200) return { ok: true, changed: false };
      thread.replies.push(op.reply);
      break;
    }
    case "comment-resolve": {
      const thread = (room.comments || []).find((c) => c.id === op.threadId);
      if (!thread || thread.resolved === op.resolved) return { ok: true, changed: false };
      thread.resolved = op.resolved;
      break;
    }
    case "comment-delete": {
      const before = (room.comments || []).length;
      room.comments = (room.comments || []).filter((c) => c.id !== op.threadId);
      if (room.comments.length === before) return { ok: true, changed: false };
      break;
    }
    default:
      return { ok: false, changed: false, error: "invalid op" };
  }

  room.rev += 1;
  room.touched = Date.now();
  return { ok: true, changed: true, op };
}

module.exports = {
  MAX_RAW_BYTES,
  MAX_OBJECTS,
  MAX_COMMENTS,
  OBJECT_TYPES,
  sanitizeAnchor,
  sanitizeProps,
  sanitizeObject,
  sanitizeComment,
  sanitizeReply,
  sanitizeOp,
  createRoom,
  applyOp,
};
