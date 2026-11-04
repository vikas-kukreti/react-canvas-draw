import { MIN_SIZE, HIT_TOLERANCE } from "../constants";

const uid = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID().slice(0, 12)
    : Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/**
 * Shape kind: rect | rounded | ellipse | diamond | db | text | arrow | pen
 *
 * Boxes/text  : x, y, w, h
 * Arrow       : endpoints resolved from `from`/`to`
 *               anchor = {id, fx, fy} (glued to a shape, fraction of its size)
 *               or     = {x, y}          (free world position)
 *               head: 1 = arrowhead at the `to` end, 0 = plain line
 * Pen         : points = [[x,y], ...]
 * All shapes  : stroke, sw (stroke width), fill, fs (font size), text
 */
export const mkObject = (type, props = {}) => ({
  id: uid(),
  x: 0,
  y: 0,
  w: 0,
  h: 0,
  stroke: props.stroke || "#1f2328",
  sw: 2,
  fill: null,
  fs: 16,
  text: "",
  head: 0,
  points: null,
  from: null,
  to: null,
  ...props,
  type,
});

export const shapeMeta = {
  rect: {},
  rounded: { radius: 10 },
  ellipse: {},
  diamond: {},
  db: {},
  text: {},
  arrow: {},
  line: {},
  pen: {},
};

export const isShape = (o) =>
  ["rect", "rounded", "ellipse", "diamond", "db"].includes(o.type);
export const isBoxLike = (o) => isShape(o) || o.type === "text";
export const isArrow = (o) => o.type === "arrow" || o.type === "line";

/** Bounding box of any object (arrows/pen resolve their live geometry). */
export const objectBounds = (obj, doc) => {
  if (isArrow(obj)) {
    const [x1, y1] = resolveAnchor(obj.from, doc);
    const [x2, y2] = resolveAnchor(obj.to, doc);
    const pad = (obj.sw || 2) + 6;
    const minX = Math.min(x1, x2) - pad;
    const minY = Math.min(y1, y2) - pad;
    return { x: minX, y: minY, w: Math.max(x1, x2) + pad - minX, h: Math.max(y1, y2) + pad - minY };
  }
  if (obj.type === "pen") {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [px, py] of obj.points) {
      if (px < minX) minX = px;
      if (py < minY) minY = py;
      if (px > maxX) maxX = px;
      if (py > maxY) maxY = py;
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }
  return { x: obj.x, y: obj.y, w: obj.w, h: obj.h };
};

/** anchor -> [x, y] in world space */
export const resolveAnchor = (anchor, doc) => {
  if (!anchor) return [0, 0];
  if (anchor.id && doc) {
    const shape = doc.find((o) => o.id === anchor.id);
    if (shape) return [shape.x + anchor.fx * shape.w, shape.y + anchor.fy * shape.h];
  }
  return [anchor.x || 0, anchor.y || 0];
};

/** Which shape sits under a world point (topmost first), or null. */
export const shapeAt = (doc, wx, wy) => {
  for (let i = doc.length - 1; i >= 0; i--) {
    const o = doc[i];
    if (!isBoxLike(o)) continue;
    const b = objectBounds(o, doc);
    if (wx >= b.x && wx <= b.x + b.w && wy >= b.y && wy <= b.y + b.h) return o;
  }
  return null;
};

/**
 * Anchor {id,fx,fy} if world point is on a shape (fx/fy are where inside it),
 * otherwise a free anchor {x, y}.
 */
export const anchorFromPoint = (doc, wx, wy) => {
  const shape = shapeAt(doc, wx, wy);
  if (!shape) return { x: wx, y: wy };
  return {
    id: shape.id,
    fx: shape.w ? (wx - shape.x) / shape.w : 0.5,
    fy: shape.h ? (wy - shape.y) / shape.h : 0.5,
  };
};

export const moveTo = (doc, ids, dx, dy) => {
  const set = new Set(ids);
  for (const o of doc) {
    if (!set.has(o.id)) continue;
    if (isBoxLike(o)) {
      o.x += dx;
      o.y += dy;
    } else if (isArrow(o)) {
      if (o.from && !o.from.id) { o.from.x += dx; o.from.y += dy; }
      if (o.to && !o.to.id) { o.to.x += dx; o.to.y += dy; }
    } else if (o.type === "pen") {
      o.points = o.points.map(([px, py]) => [px + dx, py + dy]);
    }
  }
};

export const resizeTo = (obj, b) => {
  obj.x = b.x;
  obj.y = b.y;
  obj.w = Math.max(MIN_SIZE, b.w);
  obj.h = Math.max(MIN_SIZE, b.h);
};

export const snapCreate = (type, [x1, y1], [x2, y2]) => {
  const x = Math.min(x1, x2);
  const y = Math.min(y1, y2);
  let w = Math.abs(x2 - x1);
  let h = Math.abs(y2 - y1);
  if (type === "text") {
    w = Math.max(90, w);
    h = Math.max(Math.abs(y2 - y1) || 24, 24);
  }
  return { x, y, w: Math.max(MIN_SIZE, w), h: Math.max(MIN_SIZE, h) };
};

/* ---------------------------------- drawing ---------------------------------- */

const pathRoundedRect = (ctx, x, y, w, h, r) => {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
};

const pathCylinder = (ctx, x, y, w, h) => {
  const ry = Math.min(h / 4, 16);
  ctx.beginPath();
  ctx.moveTo(x, y + ry);
  ctx.ellipse(x + w / 2, y + ry, w / 2, ry, 0, Math.PI, 0);
  ctx.lineTo(x + w, y + h - ry);
  ctx.ellipse(x + w / 2, y + h - ry, w / 2, ry, 0, 0, Math.PI);
  ctx.closePath();
};

const pathDiamond = (ctx, x, y, w, h) => {
  ctx.beginPath();
  ctx.moveTo(x + w / 2, y);
  ctx.lineTo(x + w, y + h / 2);
  ctx.lineTo(x + w / 2, y + h);
  ctx.lineTo(x, y + h / 2);
  ctx.closePath();
};

const shapePath = (ctx, obj) => {
  const { x, y, w, h, type } = obj;
  if (type === "rounded") return pathRoundedRect(ctx, x, y, w, h, shapeMeta.rounded.radius);
  if (type === "ellipse") {
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    return;
  }
  if (type === "diamond") return pathDiamond(ctx, x, y, w, h);
  if (type === "db") return pathCylinder(ctx, x, y, w, h);
  ctx.beginPath(); // rect
  ctx.rect(x, y, w, h);
};

const wrapText = (ctx, text, maxWidth) => {
  const lines = [];
  for (const rawLine of text.split("\n")) {
    const words = rawLine.split(" ");
    let line = "";
    for (const word of words) {
      const next = line ? line + " " + word : word;
      if (ctx.measureText(next).width <= maxWidth) {
        line = next;
      } else {
        if (line) lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines;
};

export const drawObject = (ctx, obj, doc) => {
  ctx.save();
  ctx.strokeStyle = obj.stroke;
  ctx.fillStyle = obj.fill || obj.stroke;
  ctx.lineWidth = obj.sw || 2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (isBoxLike(obj)) {
    if (obj.type !== "text") {
      // fill first, then stroke so the border stays crisp on top
      if (obj.fill) {
        ctx.save();
        ctx.fillStyle = obj.fill;
        shapePath(ctx, obj);
        ctx.fill();
        ctx.restore();
      }
      shapePath(ctx, obj);
      ctx.stroke();
    }
    if (obj.text) {
      ctx.font = `600 ${obj.fs || 16}px "Segoe UI", system-ui, sans-serif`;
      ctx.fillStyle = obj.stroke;
      ctx.textBaseline = "middle";
      ctx.textAlign = "center";
      const lines = wrapText(ctx, obj.text, obj.w - 12);
      const lineH = (obj.fs || 16) * 1.3;
      let cy = obj.y + obj.h / 2 - ((lines.length - 1) * lineH) / 2;
      for (const line of lines) {
        ctx.fillText(line, obj.x + obj.w / 2, cy);
        cy += lineH;
      }
    }
  } else if (isArrow(obj)) {
    const [x1, y1] = resolveAnchor(obj.from, doc);
    const [x2, y2] = resolveAnchor(obj.to, doc);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    if (obj.head) drawArrowHead(ctx, x1, y1, x2, y2, obj);
  } else if (obj.type === "pen") {
    const pts = obj.points;
    if (pts.length > 1) {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      ctx.lineTo(pts[0][0], pts[0][1]);
      for (const [px, py] of pts) ctx.lineTo(px, py);
      ctx.stroke();
    }
  }
  ctx.restore();
};

const drawArrowHead = (ctx, x1, y1, x2, y2, obj) => {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const size = 9 + (obj.sw || 2) * 1.5;
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - size * Math.cos(angle - Math.PI / 7), y2 - size * Math.sin(angle - Math.PI / 7));
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - size * Math.cos(angle + Math.PI / 7), y2 - size * Math.sin(angle + Math.PI / 7));
  ctx.stroke();
};

export const drawDoc = (ctx, doc) => {
  for (const o of doc) drawObject(ctx, o, doc);
};

/* -------------------------------- hit testing ------------------------------- */

const distToSegment = (px, py, x1, y1, x2, y2) => {
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = x1 + t * dx, cy = y1 + t * dy;
  return Math.hypot(px - cx, py - cy);
};

/** Top-most object at a world point, or null. */
export const objectAt = (doc, wx, wy) => {
  for (let i = doc.length - 1; i >= 0; i--) {
    const o = doc[i];
    const b = objectBounds(o, doc);
    if (wx < b.x || wx > b.x + b.w || wy < b.y || wy > b.y + b.h) continue;
    if (isBoxLike(o)) return o;
    if (isArrow(o)) {
      const [x1, y1] = resolveAnchor(o.from, doc);
      const [x2, y2] = resolveAnchor(o.to, doc);
      if (distToSegment(wx, wy, x1, y1, x2, y2) <= HIT_TOLERANCE + (o.sw || 2)) return o;
    } else if (o.type === "pen") {
      for (let j = 1; j < o.points.length; j++) {
        if (distToSegment(wx, wy, ...o.points[j - 1], ...o.points[j]) <= HIT_TOLERANCE + (o.sw || 2))
          return o;
      }
    }
  }
  return null;
};

export const objectsInRect = (doc, rect) => {
  if (!rect) return [];
  return doc.filter((o) => {
    const b = objectBounds(o, doc);
    return b.x < rect.x + rect.w && b.x + b.w > rect.x && b.y < rect.y + rect.h && b.y + b.h > rect.y;
  });
};

/** Handle under a world point for a selected box-like object, or null. */
export const handleAt = (obj, doc, wx, wy, zoom) => {
  if (!isBoxLike(obj)) return null;
  const b = objectBounds(obj, doc);
  const tol = 10 / zoom;
  const anchorEnds = [
    { dir: "nw", x: b.x, y: b.y },
    { dir: "se", x: b.x + b.w, y: b.y + b.h },
  ];
  for (const h of anchorEnds) {
    if (Math.abs(wx - h.x) <= tol && Math.abs(wy - h.y) <= tol) return h.dir;
  }
  return null;
};

export const computeResize = (dir, start, [x1, y1], [x2, y2]) => {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let { x, y, w, h } = start;
  if (dir === "nw") {
    x += Math.min(dx, w - MIN_SIZE);
    y += Math.min(dy, h - MIN_SIZE);
    w -= Math.min(dx, w - MIN_SIZE);
    h -= Math.min(dy, h - MIN_SIZE);
  } else {
    w = Math.max(MIN_SIZE, w + dx);
    h = Math.max(MIN_SIZE, h + dy);
  }
  return { x, y, w, h };
};

/* --------------------------- export / import helpers -------------------------- */

export const docBounds = (doc) => {
  const merged = doc.reduce(
    (acc, o) => {
      const b = objectBounds(o, doc);
      acc.minX = Math.min(acc.minX, b.x);
      acc.minY = Math.min(acc.minY, b.y);
      acc.maxX = Math.max(acc.maxX, b.x + b.w);
      acc.maxY = Math.max(acc.maxY, b.y + b.h);
      return acc;
    },
    { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  );
  if (doc.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: merged.minX, y: merged.minY, w: merged.maxX - merged.minX, h: merged.maxY - merged.minY };
};

export const exportPNG = (doc) => {
  const pad = 48;
  const b = docBounds(doc);
  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max((b.w + pad * 2) * scale, 64);
  canvas.height = Math.max((b.h + pad * 2) * scale, 64);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale, 0, 0, scale, (pad - b.x) * scale, (pad - b.y) * scale);
  drawDoc(ctx, doc);
  return canvas.toDataURL("image/png");
};

/** Map legacy v1 stroke exports onto the object model. */
export const importLegacy = (items) => {
  const objects = [];
  let minX = Infinity, minY = Infinity;
  for (const it of items) {
    const path = it.path || [];
    if (path.length && it.mode !== undefined) {
      for (const [px, py] of path) {
        minX = Math.min(minX, px);
        minY = Math.min(minY, py);
      }
    }
  }
  const ox = isFinite(minX) ? -minX + 60 : 0;
  const oy = isFinite(minY) ? -minY + 60 : 0;
  for (const it of items || []) {
    const base = { stroke: it.color, sw: Math.max(2, it.stroke || 3) };
    if (it.mode === 1 && (it.path || []).length > 1) {
      objects.push({
        ...mkObject("pen"),
        ...base,
        points: it.path.map(([px, py]) => [px + ox, py + oy]),
      });
    } else if (it.mode === 3 && it.path.length === 2) {
      const [a, b] = it.path;
      objects.push({
        ...mkObject("rect"),
        ...base,
        ...snapCreate("rect", [a[0] + ox, a[1] + oy], [b[0] + ox, b[1] + oy]),
      });
    } else if (it.mode === 4 && it.path.length === 2) {
      const [[x1, y1], [x2, y2]] = it.path;
      objects.push({
        ...mkObject("ellipse"),
        ...base,
        x: x1 + ox - Math.abs(x2 - x1) - 30,
        y: y1 + oy - Math.abs(y2 - y1) - 30,
        w: (Math.abs(x2 - x1) + Math.abs(y2 - y1)) * 2 + 60,
        h: (Math.abs(x2 - x1) + Math.abs(y2 - y1)) * 2 + 60,
      });
    }
  }
  return objects;
};
