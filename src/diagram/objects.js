import { MIN_SIZE, HIT_TOLERANCE } from "../constants";

const uid = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID().slice(0, 12)
    : Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export const newObjectId = uid;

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
    const pts = arrowPoints(obj, doc);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of pts) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    const pad = (obj.sw || 2) + 6;
    return { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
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

/** Where a ray from the shape's centre toward (tx, ty) crosses its border. */
const borderPoint = (shape, tx, ty) => {
  const cx = shape.x + shape.w / 2;
  const cy = shape.y + shape.h / 2;
  const dx = tx - cx;
  const dy = ty - cy;
  if (!dx && !dy) return [cx, cy];
  const hw = Math.max(shape.w / 2, 0.001);
  const hh = Math.max(shape.h / 2, 0.001);

  if (shape.type === "ellipse") {
    const t = 1 / Math.hypot(dx / hw, dy / hh);
    return [cx + dx * t, cy + dy * t];
  }
  if (shape.type === "diamond") {
    const t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
    return [cx + dx * t, cy + dy * t];
  }
  const txEdge = dx ? hw / Math.abs(dx) : Infinity;
  const tyEdge = dy ? hh / Math.abs(dy) : Infinity;
  const t = Math.min(txEdge, tyEdge);
  return [cx + dx * t, cy + dy * t];
};

const clipAnchor = (anchor, doc, toward) => {
  const raw = resolveAnchor(anchor, doc);
  if (!anchor?.id || !doc) return raw;
  const shape = doc.find((o) => o.id === anchor.id && isBoxLike(o));
  if (!shape) return raw;
  return borderPoint(shape, toward[0], toward[1]);
};

/** Orthogonal route between two points. */
const elbowPoints = (a, b) => {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  if (Math.abs(dx) >= Math.abs(dy)) {
    const mx = (a[0] + b[0]) / 2;
    return [a, [mx, a[1]], [mx, b[1]], b];
  }
  const my = (a[1] + b[1]) / 2;
  return [a, [a[0], my], [b[0], my], b];
};

/** Resolved polyline for an arrow/line, clipped to attached shapes. */
export const arrowPoints = (obj, doc) => {
  const rawFrom = resolveAnchor(obj.from, doc);
  const rawTo = resolveAnchor(obj.to, doc);
  const from = clipAnchor(obj.from, doc, rawTo);
  const to = clipAnchor(obj.to, doc, rawFrom);
  if (obj.route === "elbow") return elbowPoints(from, to);
  return [from, to];
};

export const arrowMidpoint = (points) => {
  if (!points.length) return [0, 0];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  let remaining = total / 2;
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i - 1];
    const [x2, y2] = points[i];
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (remaining <= len) {
      const t = len ? remaining / len : 0;
      return [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t];
    }
    remaining -= len;
  }
  return points[points.length - 1];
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

const inkFor = (obj, dark) => {
  if (!dark) return obj.stroke || "#1f2328";
  // A light fill keeps dark ink readable; only lift ink on dark backgrounds.
  if (obj.fill && !isDarkInk(obj.fill)) return obj.stroke || "#1f2328";
  return readableInk(obj.stroke, true);
};

export const drawObject = (ctx, obj, doc, opts = {}) => {
  const ink = inkFor(obj, opts.dark);
  ctx.save();
  ctx.strokeStyle = ink;
  ctx.fillStyle = obj.fill || ink;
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
      ctx.fillStyle = ink;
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
    const pts = arrowPoints(obj, doc);
    applyDash(ctx, obj);
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();
    ctx.setLineDash([]);
    if (obj.head) {
      const [x1, y1] = pts[pts.length - 2];
      const [x2, y2] = pts[pts.length - 1];
      drawArrowHead(ctx, x1, y1, x2, y2, obj);
    }
    if (obj.headStart) {
      const [x1, y1] = pts[1];
      const [x2, y2] = pts[0];
      drawArrowHead(ctx, x1, y1, x2, y2, obj);
    }
    if (obj.label) drawArrowLabel(ctx, obj, pts, ink, opts.dark);
  } else if (obj.type === "pen") {
    const pts = obj.points;
    if (pts.length > 1) {
      applyDash(ctx, obj);
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (const [px, py] of pts) ctx.lineTo(px, py);
      ctx.stroke();
      ctx.setLineDash([]);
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

const applyDash = (ctx, obj) => {
  if (!obj.dash) {
    ctx.setLineDash([]);
    return;
  }
  const parts = obj.dash
    .split(/[ ,]+/)
    .map(Number)
    .filter((n) => Number.isFinite(n) && n >= 0);
  ctx.setLineDash(parts.length ? parts : []);
};

const isDarkInk = (hex) => {
  if (typeof hex !== "string" || !/^#[0-9a-fA-F]{3,8}$/.test(hex)) return false;
  let h = hex.slice(1);
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b < 110;
};

const readableInk = (hex, dark) => (dark && isDarkInk(hex) ? "#e7e9ee" : hex);

const drawArrowLabel = (ctx, obj, pts, ink, dark) => {
  const [mx, my] = arrowMidpoint(pts);
  const fs = obj.fs || 13;
  ctx.save();
  ctx.font = `600 ${fs}px "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const w = ctx.measureText(obj.label).width;
  ctx.fillStyle = dark ? "rgba(27,29,34,0.94)" : "rgba(255,255,255,0.94)";
  ctx.fillRect(mx - w / 2 - 5, my - fs / 2 - 3, w + 10, fs + 6);
  ctx.fillStyle = ink;
  ctx.fillText(obj.label, mx, my);
  ctx.restore();
};

export const drawDoc = (ctx, doc, opts = {}) => {
  for (const o of doc) drawObject(ctx, o, doc, opts);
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
      const pts = arrowPoints(o, doc);
      for (let j = 1; j < pts.length; j++) {
        if (distToSegment(wx, wy, ...pts[j - 1], ...pts[j]) <= HIT_TOLERANCE + (o.sw || 2)) return o;
      }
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
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  const handles = [
    { dir: "nw", x: b.x, y: b.y },
    { dir: "n", x: cx, y: b.y },
    { dir: "ne", x: b.x + b.w, y: b.y },
    { dir: "e", x: b.x + b.w, y: cy },
    { dir: "se", x: b.x + b.w, y: b.y + b.h },
    { dir: "s", x: cx, y: b.y + b.h },
    { dir: "sw", x: b.x, y: b.y + b.h },
    { dir: "w", x: b.x, y: cy },
  ];
  for (const h of handles) {
    if (Math.abs(wx - h.x) <= tol && Math.abs(wy - h.y) <= tol) return h.dir;
  }
  return null;
};

export const computeResize = (dir, start, [x1, y1], [x2, y2]) => {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let left = start.x;
  let top = start.y;
  let right = start.x + start.w;
  let bottom = start.y + start.h;

  if (dir.includes("w")) left = Math.min(start.x + dx, right - MIN_SIZE);
  if (dir.includes("e")) right = Math.max(start.x + start.w + dx, left + MIN_SIZE);
  if (dir.includes("n")) top = Math.min(start.y + dy, bottom - MIN_SIZE);
  if (dir.includes("s")) bottom = Math.max(start.y + start.h + dy, top + MIN_SIZE);

  return { x: left, y: top, w: right - left, h: bottom - top };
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

export const exportSVG = (doc, { background = "#ffffff", padding = 48, dark = false } = {}) => {
  const b = docBounds(doc);
  const width = Math.max(b.w + padding * 2, 64);
  const height = Math.max(b.h + padding * 2, 64);
  const vx = b.x - padding;
  const vy = b.y - padding;
  const esc = (s) =>
    String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  const color = (v, fallback) => (typeof v === "string" && /^#[0-9a-fA-F]{3,8}$/.test(v) ? v : fallback);
  const inkOf = (o) => {
    const base = color(o.stroke, "#1f2328");
    if (!dark) return base;
    if (o.fill && !isDarkInk(o.fill)) return base;
    return readableInk(base, true);
  };
  const dashAttr = (o) => (o.dash ? ` stroke-dasharray="${esc(o.dash)}"` : "");
  const strokeAttrs = (o) =>
    `fill="${esc(o.fill || "none")}" stroke="${esc(inkOf(o))}" stroke-width="${o.sw || 2}"${dashAttr(o)}`;

  const shapeSvg = (o) => {
    if (o.type === "rect") {
      return `<rect x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" ${strokeAttrs(o)}/>`;
    }
    if (o.type === "rounded") {
      const r = Math.min(10, o.w / 2, o.h / 2);
      return `<rect x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" rx="${r}" ${strokeAttrs(o)}/>`;
    }
    if (o.type === "ellipse") {
      return `<ellipse cx="${o.x + o.w / 2}" cy="${o.y + o.h / 2}" rx="${o.w / 2}" ry="${o.h / 2}" ${strokeAttrs(o)}/>`;
    }
    if (o.type === "diamond") {
      const pts = [
        [o.x + o.w / 2, o.y],
        [o.x + o.w, o.y + o.h / 2],
        [o.x + o.w / 2, o.y + o.h],
        [o.x, o.y + o.h / 2],
      ];
      return `<polygon points="${pts.map((p) => p.join(",")).join(" ")}" ${strokeAttrs(o)}/>`;
    }
    // cylinder / database
    const ry = Math.min(o.h / 4, 16);
    const d = `M ${o.x} ${o.y + ry} A ${o.w / 2} ${ry} 0 0 1 ${o.x + o.w} ${o.y + ry} L ${o.x + o.w} ${o.y + o.h - ry} A ${o.w / 2} ${ry} 0 0 1 ${o.x} ${o.y + o.h - ry} Z`;
    return `<path d="${d}" ${strokeAttrs(o)}/><ellipse cx="${o.x + o.w / 2}" cy="${o.y + ry}" rx="${o.w / 2}" ry="${ry}" fill="none" stroke="${esc(inkOf(o))}" stroke-width="${o.sw || 2}"${dashAttr(o)}/>`;
  };

  const approxWidth = (text, fs) => String(text).length * fs * 0.56;
  const wrap = (text, maxWidth, fs) => {
    const out = [];
    const perLine = Math.max(4, Math.floor(maxWidth / (fs * 0.56)));
    for (const raw of String(text).split("\n")) {
      let line = "";
      for (const word of raw.split(" ")) {
        const next = line ? `${line} ${word}` : word;
        if (next.length <= perLine) line = next;
        else {
          if (line) out.push(line);
          line = word;
        }
      }
      out.push(line);
    }
    return out;
  };

  const textSvg = (o) => {
    if (!o.text) return "";
    const fs = o.fs || 16;
    const lines = wrap(o.text, Math.max(o.w - 12, 20), fs);
    const lineH = fs * 1.3;
    const startY = o.y + o.h / 2 - ((lines.length - 1) * lineH) / 2;
    return lines
      .map(
        (line, i) =>
          `<text x="${o.x + o.w / 2}" y="${startY + i * lineH}" fill="${esc(inkOf(o))}" font-family="Segoe UI, system-ui, sans-serif" font-size="${fs}" font-weight="600" text-anchor="middle" dominant-baseline="middle">${esc(line)}</text>`
      )
      .join("");
  };

  const arrowSvg = (o) => {
    const pts = arrowPoints(o, doc);
    const d = `M ${pts.map((p) => p.join(" ")).join(" L ")}`;
    let head = "";
    if (o.head) {
      const [x1, y1] = pts[pts.length - 2];
      const [x2, y2] = pts[pts.length - 1];
      head += arrowHeadSvg(x1, y1, x2, y2, o);
    }
    if (o.headStart) {
      const [x1, y1] = pts[1];
      const [x2, y2] = pts[0];
      head += arrowHeadSvg(x1, y1, x2, y2, o);
    }
    let label = "";
    if (o.label) {
      const [mx, my] = arrowMidpoint(pts);
      const fs = o.fs || 13;
      const w = approxWidth(o.label, fs);
      label = `<rect x="${mx - w / 2 - 5}" y="${my - fs / 2 - 3}" width="${w + 10}" height="${fs + 6}" fill="${dark ? "#1b1d22" : "#ffffff"}" opacity="0.94"/><text x="${mx}" y="${my}" fill="${esc(inkOf(o))}" font-family="Segoe UI, system-ui, sans-serif" font-size="${fs}" font-weight="600" text-anchor="middle" dominant-baseline="middle">${esc(o.label)}</text>`;
    }
    return `<path d="${d}" fill="none" stroke="${esc(inkOf(o))}" stroke-width="${o.sw || 2}" stroke-linecap="round" stroke-linejoin="round"${dashAttr(o)}/>${head}${label}`;
  };

  const arrowHeadSvg = (x1, y1, x2, y2, o) => {
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const size = 9 + (o.sw || 2) * 1.5;
    const p1 = [x2 - size * Math.cos(angle - Math.PI / 7), y2 - size * Math.sin(angle - Math.PI / 7)];
    const p2 = [x2 - size * Math.cos(angle + Math.PI / 7), y2 - size * Math.sin(angle + Math.PI / 7)];
    return `<path d="M ${x2} ${y2} L ${p1[0]} ${p1[1]} M ${x2} ${y2} L ${p2[0]} ${p2[1]}" fill="none" stroke="${esc(inkOf(o))}" stroke-width="${o.sw || 2}" stroke-linecap="round"/>`;
  };

  const body = doc
    .map((o) => {
      if (isBoxLike(o)) return o.type === "text" ? textSvg(o) : `${shapeSvg(o)}${textSvg(o)}`;
      if (isArrow(o)) return arrowSvg(o);
      if (o.type === "pen") {
        const pts = (o.points || []).map((p) => p.join(",")).join(" ");
        return `<polyline points="${pts}" fill="none" stroke="${esc(inkOf(o))}" stroke-width="${o.sw || 2}" stroke-linecap="round" stroke-linejoin="round"${dashAttr(o)}/>`;
      }
      return "";
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${vx} ${vy} ${width} ${height}">${background ? `<rect x="${vx}" y="${vy}" width="${width}" height="${height}" fill="${esc(background)}"/>` : ""}${body}</svg>`;
};

export const exportPNG = (doc, { background = "#ffffff", dark = false } = {}) => {
  const pad = 48;
  const b = docBounds(doc);
  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max((b.w + pad * 2) * scale, 64);
  canvas.height = Math.max((b.h + pad * 2) * scale, 64);
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.setTransform(scale, 0, 0, scale, (pad - b.x) * scale, (pad - b.y) * scale);
  drawDoc(ctx, doc, { dark });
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
