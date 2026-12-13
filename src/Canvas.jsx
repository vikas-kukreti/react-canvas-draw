import { useEffect, useRef, useState } from "react";
import { TOOLS, ZOOM_MIN, ZOOM_MAX, ZOOM_STEP, GRID_STEP, UNDO_LIMIT, MIN_SIZE, STROKE_PRESETS } from "./constants";
import {
  mkObject,
  isBoxLike,
  isArrow,
  objectAt,
  objectBounds,
  objectsInRect,
  handleAt,
  computeResize,
  resizeTo,
  anchorFromPoint,
  resolveAnchor,
  arrowPoints,
  arrowMidpoint,
  drawObject,
  docBounds,
  exportPNG,
  exportSVG,
  importLegacy,
  moveTo,
  newObjectId,
} from "./diagram/objects";
import { connectCollab, closeCollab, sendOp, sendCursor, sendPresence, sendReaction } from "./collab";
import { Icon } from "./components";
import { TEMPLATES, buildTemplate } from "./diagram/templates";

// Set for the GitHub Pages build, where there is no WebSocket server.
// The canvas then runs as a local-first demo with browser persistence.
const STATIC_DEMO = import.meta.env.VITE_STATIC_DEMO === "1";

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const clone = (o) => JSON.parse(JSON.stringify(o));

const measureCtx = document.createElement("canvas").getContext("2d");
measureCtx.font = `600 16px "Segoe UI", system-ui, sans-serif`;

const DEFAULT_SIZES = {
  rect: [140, 50],
  rounded: [140, 50],
  ellipse: [130, 72],
  diamond: [130, 76],
  db: [130, 84],
};

const SELECT_COLOR = "#2f6fed";

const snapRect = (a, b) => {
  const x = Math.min(a[0], b[0]);
  const y = Math.min(a[1], b[1]);
  return { x, y, w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]) };
};

/* Hand-written live props for update ops, per object kind. */
const stateOf = (o) => {
  if (isBoxLike(o)) return { x: o.x, y: o.y, w: o.w, h: o.h, text: o.text, fs: o.fs };
  if (isArrow(o)) {
    return {
      from: clone(o.from),
      to: clone(o.to),
      head: o.head,
      headStart: o.headStart,
      route: o.route,
      dash: o.dash,
      label: o.label,
    };
  }
  return { points: o.points, dash: o.dash };
};

function RecentBoards({ room }) {
  const [boards] = useState(() => {
    try {
      return Object.keys(localStorage)
        .filter(key => key.startsWith("sdc:demo:") && key !== `sdc:demo:${room}`)
        .map(key => {
          const { objects, comments, savedAt, title } = JSON.parse(localStorage.getItem(key));
          if (!objects?.length && !comments?.length) return null;
          const id = key.slice("sdc:demo:".length);
          return { id, savedAt, title: title || objects?.find(o => o.text)?.text || "Untitled" };
        })
        .filter(Boolean)
        .sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0)).slice(0, 3);
    } catch { return []; }
  });
  if (!boards.length) return null;
  return <div className="recent">Recent boards
    {boards.map(board => (
      <a key={board.id} href={`#r=${board.id}`} title={board.id}>
        {board.title} · {board.id.slice(0, 4)}
      </a>
    ))}
  </div>;
}

function TemplatePreview({ id }) {
  const chat = id === "chat";
  const limit = id === "rate-limiter";
  return <svg className={`preview ${id}`} viewBox="0 0 200 108" aria-hidden="true">
    <g stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" fill="white">
      <path d={chat ? "M39 27H58V81H39M58 54H162" : "M38 54H135V27H160M135 54V81H160"} fill="none"/>
      <path d="m68 50 4 4-4 4" fill="none"/>
      {chat ? <><path d="M14 16h29v20H25l-7 6v-6h-4z"/><path d="M14 70h29v20h-4v6l-7-6H14z"/></> : <circle cx="28" cy="54" r="12"/>}
      {limit ? <path d="m97 32 22 22-22 22-22-22z" fill="currentColor"/> : <rect x="76" y="39" width="41" height="30" rx="7" fill="currentColor"/>}
      <path d={limit ? "m90 54 5 5 9-10" : chat ? "M87 51h19M87 57h12" : "M94 50h-3a4 4 0 0 0 0 8h3m5-8h3a4 4 0 0 1 0 8h-3m-7-4h9"} stroke="white" fill="none"/>
      <g transform={`translate(158 ${chat ? 42 : 15})`}>
        <path d="M0 5v16a14 5 0 0 0 28 0V5"/><ellipse cx="14" cy="5" rx="14" ry="5"/><path d="M0 13a14 5 0 0 0 28 0"/>
      </g>
      {!chat && <rect x="157" y="70" width="30" height="22" rx="5"/>}
    </g>
  </svg>;
}

const Canvas = ({ tool, settings, profile, room, apiRef, darkCanvas, onImport, onToast, onTool, onHistory, onSelect, onPeers, onStatus, onZoom, onSettings, toolbarOpen, readOnly }) => {
  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;
  const hostRef = useRef(null);
  const canvasRef = useRef(null);
  const ctxRef = useRef(null);
  const cursorLayerRef = useRef(null);
  const editAreaRef = useRef(null);

  const docRef = useRef([]);
  const selRef = useRef(new Set());
  const camRef = useRef({ x: 0, y: 0, z: 1, initialized: false });
  const dragRef = useRef(null);
  const draftRef = useRef(null);
  const pastRef = useRef([]);
  const futureRef = useRef([]);
  const editRef = useRef(null);
  const peersRef = useRef({});
  const rafRef = useRef(0);
  const toolboxRef = useRef({ tool, settings });
  const selToolbarRef = useRef(null);
  const clipboardRef = useRef([]);
  const pasteCountRef = useRef(0);
  const guidesRef = useRef({ x: [], y: [] });
  const spaceRef = useRef(false);
  const commentsRef = useRef([]);
  const reactionsRef = useRef([]);
  const lastCursorWorldRef = useRef(null);
  const reactionLayerRef = useRef(null);
  const commentLayerRef = useRef(null);
  const minimapRef = useRef(null);
  const minimapAtRef = useRef(0);
  const minimapTimerRef = useRef(null);
  const pointersRef = useRef(new Map());
  const pinchRef = useRef(null);
  const darkRef = useRef(darkCanvas);
  const profileRef = useRef(profile);
  const demoSaveTimerRef = useRef(null);
  const demoTitleRef = useRef("");
  const demoInitRef = useRef(null);

  const [peers, setPeers] = useState({});
  const [editing, setEditing] = useState(null);
  const [comments, setComments] = useState([]);
  const [reactions, setReactions] = useState([]);
  const [commentDraft, setCommentDraft] = useState(null);
  const [activeComment, setActiveComment] = useState(null);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [selCount, setSelCount] = useState(0);
  const [spaceDown, setSpaceDown] = useState(false);
  const [docCount, setDocCount] = useState(0);
  const [emptyDismissed, setEmptyDismissed] = useState(false);

  toolboxRef.current = { tool, settings };
  peersRef.current = peers;
  commentsRef.current = comments;
  reactionsRef.current = reactions;
  darkRef.current = darkCanvas;
  profileRef.current = profile;

  const propsRef = useRef({});
  propsRef.current = { onTool, onHistory, onSelect, onPeers, onStatus, onZoom, onToast, onSettings };

  // Static (GitHub Pages) builds have no sync server; persist to localStorage
  // so the demo survives a refresh.
  const flushDemoSave = () => {
    if (!demoSaveTimerRef.current) return;
    clearTimeout(demoSaveTimerRef.current);
    demoSaveTimerRef.current = null;
    try {
      localStorage.setItem(
        `sdc:demo:${room}`,
        JSON.stringify({ savedAt: Date.now(), title: demoTitleRef.current, objects: docRef.current, comments: commentsRef.current })
      );
      propsRef.current.onStatus?.("local");
    } catch {
      propsRef.current.onStatus?.("unsaved");
      propsRef.current.onToast?.({ message: "Couldn’t save locally. Export JSON to keep your work." });
    }
  };
  useEffect(() => {
    if (!STATIC_DEMO) return;
    window.addEventListener("pagehide", flushDemoSave);
    return () => window.removeEventListener("pagehide", flushDemoSave);
  }, [room]);

  const scheduleDemoSave = () => {
    if (!STATIC_DEMO) return;
    clearTimeout(demoSaveTimerRef.current);
    demoSaveTimerRef.current = setTimeout(flushDemoSave, 300);
  };

  /* ------------------------------- notify ------------------------------- */
  const notifyHistory = () => {
    propsRef.current.onHistory?.({
      undo: pastRef.current.length > 0,
      redo: futureRef.current.length > 0,
    });
  };
  const notifySelection = () => {
    setSelCount(selRef.current.size);
    propsRef.current.onSelect?.(selRef.current.size);
  };
  const select = (ids) => {
    selRef.current = new Set(ids);
    notifySelection();
    sendPresence([...selRef.current], editRef.current?.id || null);
  };

  /* ------------------------------- camera ------------------------------- */
  const hostSize = () => ({
    w: hostRef.current?.clientWidth || 0,
    h: hostRef.current?.clientHeight || 0,
  });
  const w2s = (wx, wy, cam = camRef.current) => [wx * cam.z + cam.x, wy * cam.z + cam.y];
  const s2w = (sx, sy, cam = camRef.current) => [(sx - cam.x) / cam.z, (sy - cam.y) / cam.z];

  const initCamera = () => {
    const { w, h } = hostSize();
    const doc = docRef.current;
    if (doc.length) {
      const b = docBounds(doc);
      const z = clamp(Math.min((w - 120) / Math.max(b.w, 1), (h - 120) / Math.max(b.h, 1), 1.4), ZOOM_MIN, ZOOM_MAX);
      camRef.current = {
        z,
        x: w / 2 - (b.x + b.w / 2) * z,
        y: h / 2 - (b.y + b.h / 2) * z,
        initialized: true,
      };
    } else {
      camRef.current = { z: 1, x: w / 2, y: h / 2, initialized: true };
    }
  };

  const zoomAt = (sx, sy, factor) => {
    const cam = camRef.current;
    const nz = clamp(cam.z * factor, ZOOM_MIN, ZOOM_MAX);
    if (nz === cam.z) return;
    const [wx, wy] = s2w(sx, sy, cam);
    cam.z = nz;
    cam.x = sx - wx * nz;
    cam.y = sy - wy * nz;
    draw();
  };

  /* ------------------------------- drawing ------------------------------ */
  const draw = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = ctxRef.current || (ctxRef.current = canvas.getContext("2d"));
    const dpr = window.devicePixelRatio || 1;
    const cam = camRef.current;
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    const bw = Math.round(W * dpr);
    const bh = Math.round(H * dpr);
    if (canvas.width !== bw) canvas.width = bw;
    if (canvas.height !== bh) canvas.height = bh;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const dark = darkRef.current;
    ctx.fillStyle = dark ? "#15171c" : "#f8f9fc";
    ctx.fillRect(0, 0, bw, bh);

    // dot grid
    const step = GRID_STEP * cam.z;
    if (step >= 9) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = dark ? "#2b3039" : "#cfd4e0";
      const x0 = Math.floor(-cam.x / step) * step;
      const y0 = Math.floor(-cam.y / step) * step;
      for (let sx = x0; sx <= W; sx += step) {
        for (let sy = y0; sy <= H; sy += step) {
          ctx.fillRect(sx, sy, 1.3, 1.3);
        }
      }
    }

    // world space
    ctx.setTransform(dpr * cam.z, 0, 0, dpr * cam.z, dpr * cam.x, dpr * cam.y);
    const vx0=(0-cam.x)/cam.z, vy0=(0-cam.y)/cam.z, vx1=(W-cam.x)/cam.z, vy1=(H-cam.y)/cam.z;
    const doc = docRef.current;
    for (const o of doc) {
      const b = objectBounds(o, doc);
      if (b.x > vx1 || b.x + b.w < vx0 || b.y > vy1 || b.y + b.h < vy0) continue;
      drawObject(ctx, o, doc, { dark });
    }
    if (draftRef.current) drawObject(ctx, draftRef.current, doc, { dark });

    // screen-space overlays
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const id of selRef.current) {
      const o = doc.find((d) => d.id === id);
      if (!o) continue;
      const b = objectBounds(o, doc);
      const [sx, sy] = w2s(b.x, b.y, cam);
      const sw = b.w * cam.z;
      const sh = b.h * cam.z;
      ctx.strokeStyle = SELECT_COLOR;
      ctx.lineWidth = 1.5;
      ctx.setLineDash(isBoxLike(o) ? [] : [5, 4]);
      ctx.strokeRect(sx - 2, sy - 2, sw + 4, sh + 4);
      ctx.setLineDash([]);
      if (isBoxLike(o) && selRef.current.size === 1) {
        const handles = [
          [sx - 2, sy - 2],
          [sx + sw / 2, sy - 2],
          [sx + sw + 2, sy - 2],
          [sx + sw + 2, sy + sh / 2],
          [sx + sw + 2, sy + sh + 2],
          [sx + sw / 2, sy + sh + 2],
          [sx - 2, sy + sh + 2],
          [sx - 2, sy + sh / 2],
        ];
        for (const [hx, hy] of handles) {
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(hx - 4, hy - 4, 8, 8);
          ctx.strokeRect(hx - 4, hy - 4, 8, 8);
        }
      }
    }
    const guides = guidesRef.current;
    if (guides.x.length || guides.y.length) {
      ctx.strokeStyle = "rgba(47,111,237,0.75)";
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      for (const wx of guides.x) {
        const [gx] = w2s(wx, 0, cam);
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, H);
        ctx.stroke();
      }
      for (const wy of guides.y) {
        const [, gy] = w2s(0, wy, cam);
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(W, gy);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    const drag = dragRef.current;
    if (drag?.mode === "rubber") {
      const [sx0, sy0] = w2s(...drag.startWorld, cam);
      const [sx1, sy1] = w2s(...drag.curWorld, cam);
      ctx.strokeStyle = SELECT_COLOR;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(Math.min(sx0, sx1), Math.min(sy0, sy1), Math.abs(sx1 - sx0), Math.abs(sy1 - sy0));
      ctx.setLineDash([]);
      ctx.fillStyle = "rgba(47,111,237,0.08)";
      ctx.fillRect(Math.min(sx0, sx1), Math.min(sy0, sy1), Math.abs(sx1 - sx0), Math.abs(sy1 - sy0));
    }

    // remote selections / editing indicators
    for (const p of Object.values(peersRef.current)) {
      const color = p.color || "#888";
      for (const id of p.selection || []) {
        const o = doc.find((d) => d.id === id);
        if (!o) continue;
        const b = objectBounds(o, doc);
        const [sx, sy] = w2s(b.x, b.y, cam);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(sx - 3, sy - 3, b.w * cam.z + 6, b.h * cam.z + 6);
        ctx.setLineDash([]);
      }
      if (p.editing) {
        const o = doc.find((d) => d.id === p.editing);
        if (o) {
          const b = objectBounds(o, doc);
          const [sx, sy] = w2s(b.x, b.y, cam);
          ctx.strokeStyle = color;
          ctx.lineWidth = 2;
          ctx.strokeRect(sx - 3, sy - 3, b.w * cam.z + 6, b.h * cam.z + 6);
          const label = `${p.name || "Guest"} editing`;
          ctx.font = `600 10px "Segoe UI", system-ui, sans-serif`;
          const tw = ctx.measureText(label).width;
          ctx.fillStyle = color;
          ctx.fillRect(sx - 3, sy - 20, tw + 10, 15);
          ctx.fillStyle = "#ffffff";
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(label, sx + 2, sy - 12.5);
        }
      }
    }

    // remote cursors
    const layer = cursorLayerRef.current;
    if (layer) {
      for (const el of layer.children) {
        const p = peersRef.current[el.dataset.peer];
        if (!p || p.x == null) { el.style.display = "none"; continue; }
        el.style.display = "block";
        const idle = p.at ? Date.now() - p.at : 0;
        el.style.opacity = idle > 30000 ? "0" : idle > 6000 ? "0.4" : "1";
        const [sx, sy] = w2s(p.x, p.y, cam);
        el.style.transform = `translate(${sx}px, ${sy}px)`;
      }
    }

    // reaction bursts
    const rlayer = reactionLayerRef.current;
    if (rlayer) {
      for (const el of rlayer.children) {
        const r = reactionsRef.current.find((x) => x.key === el.dataset.key);
        if (!r || r.x == null || r.y == null) {
          el.style.display = "none";
          continue;
        }
        el.style.display = "block";
        const [sx, sy] = w2s(r.x, r.y, cam);
        el.style.transform = `translate(${sx}px, ${sy}px)`;
      }
    }

    // comment pins
    const clayer = commentLayerRef.current;
    if (clayer) {
      for (const el of clayer.children) {
        const c = commentsRef.current.find((x) => x.id === el.dataset.comment);
        if (!c) {
          el.style.display = "none";
          continue;
        }
        el.style.display = "flex";
        const [sx, sy] = w2s(c.x, c.y, cam);
        el.style.transform = `translate(${sx}px, ${sy}px)`;
        el.style.backgroundColor = c.color || "#4cb2ff";
      }
    }

    positionEditor(cam);
    positionSelectionToolbar(cam);
    drawMinimap();

    if (propsRef.current._lastZoom !== cam.z) {
      propsRef.current._lastZoom = cam.z;
      propsRef.current.onZoom?.(cam.z);
    }
  };

  const positionEditor = (cam = camRef.current) => {
    const el = editAreaRef.current;
    if (!el || !editRef.current) return;
    const doc = docRef.current;
    const obj = doc.find((d) => d.id === editRef.current.id);
    if (editRef.current.field === "label" && obj && isArrow(obj)) {
      const [mx, my] = arrowMidpoint(arrowPoints(obj, doc));
      const [sx, sy] = w2s(mx, my, cam);
      el.style.left = `${sx - 90}px`;
      el.style.top = `${sy - 17}px`;
      el.style.width = "180px";
      el.style.height = "32px";
      el.style.fontSize = `${(obj.fs || 13) * cam.z}px`;
      el.style.color = obj.stroke || "#1f2328";
      return;
    }
    const b = obj ? objectBounds(obj, doc) : editRef.current.world;
    const [sx, sy] = w2s(b.x, b.y, cam);
    el.style.left = `${sx - 4}px`;
    el.style.top = `${sy - 3}px`;
    el.style.width = `${b.w * cam.z + 10}px`;
    el.style.height = `${Math.max(24, b.h * cam.z + 6)}px`;
    el.style.fontSize = `${(obj?.fs || 16) * cam.z}px`;
    el.style.color = obj?.stroke || "#1f2328";
  };

  const selectionScreenBounds = (cam = camRef.current) => {
    const doc = docRef.current;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const id of selRef.current) {
      const o = doc.find((d) => d.id === id);
      if (!o) continue;
      const b = objectBounds(o, doc);
      minX = Math.min(minX, b.x);
      minY = Math.min(minY, b.y);
      maxX = Math.max(maxX, b.x + b.w);
      maxY = Math.max(maxY, b.y + b.h);
    }
    if (!Number.isFinite(minX)) return null;
    const [sx, sy] = w2s(minX, minY, cam);
    return { x: sx, y: sy, w: (maxX - minX) * cam.z, h: (maxY - minY) * cam.z };
  };

  const positionSelectionToolbar = (cam = camRef.current) => {
    const el = selToolbarRef.current;
    if (!el) return;
    const b = selectionScreenBounds(cam);
    const canvas = canvasRef.current;
    if (!b || !canvas) {
      el.style.display = "none";
      return;
    }
    el.style.display = "flex";
    const half = (el.offsetWidth || 220) / 2 + 10;
    const maxLeft = Math.max(half, canvas.clientWidth - half);
    el.style.left = `${clamp(b.x + b.w / 2, half, maxLeft)}px`;
    el.style.top = `${Math.max(8, b.y - 46)}px`;
  };

  const drawMinimap = () => {
    const el = minimapRef.current;
    if (!el) return;
    const now = performance.now();
    if (now - minimapAtRef.current < 160) {
      if (!minimapTimerRef.current) {
        minimapTimerRef.current = setTimeout(() => {
          minimapTimerRef.current = null;
          drawMinimap();
        }, 160 - (now - minimapAtRef.current));
      }
      return;
    }
    minimapAtRef.current = now;
    const W = el.clientWidth;
    const H = el.clientHeight;
    if (!W || !H) return;
    const dpr = window.devicePixelRatio || 1;
    if (el.width !== Math.round(W * dpr)) el.width = Math.round(W * dpr);
    if (el.height !== Math.round(H * dpr)) el.height = Math.round(H * dpr);
    const ctx = el.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = darkRef.current ? "#1b1d22" : "#ffffff";
    ctx.fillRect(0, 0, W, H);
    const doc = docRef.current;
    if (!doc.length) return;
    const b = docBounds(doc);
    const pad = 8;
    const scale = Math.min((W - pad * 2) / Math.max(b.w, 1), (H - pad * 2) / Math.max(b.h, 1));
    const ox = (W - b.w * scale) / 2 - b.x * scale;
    const oy = (H - b.h * scale) / 2 - b.y * scale;
    const map = (x, y) => [x * scale + ox, y * scale + oy];

    ctx.globalAlpha = 0.85;
    for (const o of doc) {
      if (isBoxLike(o)) {
        const [x, y] = map(o.x, o.y);
        ctx.fillStyle = o.fill || (darkRef.current ? "#4a5160" : "#c7d0df");
        ctx.fillRect(x, y, Math.max(1, o.w * scale), Math.max(1, o.h * scale));
      } else if (isArrow(o)) {
        const pts = arrowPoints(o, doc).map(([x, y]) => map(x, y));
        ctx.strokeStyle = o.stroke || "#7a8496";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.stroke();
      } else if (o.type === "pen") {
        ctx.strokeStyle = o.stroke || "#7a8496";
        ctx.lineWidth = 1;
        ctx.beginPath();
        o.points.forEach(([x, y], i) => {
          const [mx, my] = map(x, y);
          if (i === 0) ctx.moveTo(mx, my);
          else ctx.lineTo(mx, my);
        });
        ctx.stroke();
      }
    }

    // current viewport
    const canvas = canvasRef.current;
    if (canvas) {
      const [x1, y1] = s2w(0, 0);
      const [x2, y2] = s2w(canvas.clientWidth, canvas.clientHeight);
      const [vx, vy] = map(Math.min(x1, x2), Math.min(y1, y2));
      const vw = Math.abs(x2 - x1) * scale;
      const vh = Math.abs(y2 - y1) * scale;
      ctx.globalAlpha = 1;
      ctx.fillStyle = "rgba(47,111,237,0.12)";
      ctx.fillRect(vx, vy, vw, vh);
      ctx.strokeStyle = "#2f6fed";
      ctx.lineWidth = 1.2;
      ctx.strokeRect(vx, vy, vw, vh);
    }

    // peers
    for (const p of Object.values(peersRef.current)) {
      if (p.x == null) continue;
      const [px, py] = map(p.x, p.y);
      ctx.fillStyle = p.color || "#888";
      ctx.beginPath();
      ctx.arc(px, py, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  };

  const minimapNavigate = (e) => {
    if (e.type === "pointermove" && e.buttons !== 1) return;
    const el = minimapRef.current;
    const canvas = canvasRef.current;
    if (!el || !canvas) return;
    const doc = docRef.current;
    if (!doc.length) return;
    const rect = el.getBoundingClientRect();
    const b = docBounds(doc);
    const W = rect.width;
    const H = rect.height;
    const pad = 8;
    const scale = Math.min((W - pad * 2) / Math.max(b.w, 1), (H - pad * 2) / Math.max(b.h, 1));
    const ox = (W - b.w * scale) / 2 - b.x * scale;
    const oy = (H - b.h * scale) / 2 - b.y * scale;
    const wx = (e.clientX - rect.left - ox) / scale;
    const wy = (e.clientY - rect.top - oy) / scale;
    const { w, h } = hostSize();
    camRef.current.x = w / 2 - wx * camRef.current.z;
    camRef.current.y = h / 2 - wy * camRef.current.z;
    draw();
  };

  const scheduleDraw = () => {
    if (rafRef.current) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = 0;
      draw();
    });
  };

  /* ---------------------------- object ops ------------------------------ */
  const applyOp = (op) => {
    const doc = docRef.current;
    switch (op.type) {
      case "add": {
        for (const o of op.objects || []) {
          if (!doc.find((d) => d.id === o.id)) doc.push(o);
        }
        break;
      }
      case "delete": {
        const ids = new Set(op.ids || []);
        docRef.current = doc.filter((d) => !ids.has(d.id));
        break;
      }
      case "update": {
        for (const u of op.updates || []) {
          const o = doc.find((d) => d.id === u.id);
          if (o) Object.assign(o, clone(u.props));
        }
        break;
      }
      case "restore": {
        docRef.current = (op.objects || []).map(clone);
        break;
      }
      case "comment-add": {
        setComments((prev) =>
          prev.some((c) => c.id === op.comment.id) ? prev : [...prev, op.comment]
        );
        break;
      }
      case "comment-reply": {
        setComments((prev) =>
          prev.map((c) =>
            c.id === op.threadId
              ? { ...c, replies: [...(c.replies || []), op.reply] }
              : c
          )
        );
        break;
      }
      case "comment-resolve": {
        setComments((prev) =>
          prev.map((c) => (c.id === op.threadId ? { ...c, resolved: op.resolved } : c))
        );
        break;
      }
      case "comment-delete": {
        setComments((prev) => prev.filter((c) => c.id !== op.threadId));
        break;
      }
      default:
        return;
    }
    for (const id of [...selRef.current]) {
      if (!docRef.current.find((d) => d.id === id)) selRef.current.delete(id);
    }
    if (editRef.current && !docRef.current.find((d) => d.id === editRef.current.id)) {
      editRef.current = null;
      setEditing(null);
    }
    setDocCount(docRef.current.length);
    draw();
    scheduleDemoSave();
  };

  const inverseOf = (op) => {
    const doc = docRef.current;
    switch (op.type) {
      case "add":
        return { type: "delete", ids: op.objects.map((o) => o.id) };
      case "delete": {
        const ids = new Set(op.ids);
        return { type: "add", objects: doc.filter((d) => ids.has(d.id)).map(clone) };
      }
      case "update":
        return {
          type: "update",
          updates: op.updates.map((u) => {
            const o = doc.find((d) => d.id === u.id);
            const props = {};
            for (const k of Object.keys(u.props)) props[k] = o ? clone(o[k]) : undefined;
            return { id: u.id, props };
          }),
        };
      case "restore":
        return { type: "restore", objects: doc.map(clone) };
      default:
        return null;
    }
  };

  const recordOp = (op, inverse) => {
    if (readOnlyRef.current) return;
    applyOp(op);
    sendOp(op);
    pastRef.current.push({ op, inverse });
    if (pastRef.current.length > UNDO_LIMIT) pastRef.current.shift();
    futureRef.current = [];
    notifyHistory();
  };

  const localOp = (op) => {
    const inverse = inverseOf(op);
    if (!inverse) return;
    recordOp(op, inverse);
  };

  const undo = () => {
    if (readOnlyRef.current) return;
    const entry = pastRef.current.pop();
    if (!entry) return;
    applyOp(entry.inverse);
    sendOp(entry.inverse);
    futureRef.current.push(entry);
    notifyHistory();
  };

  const redo = () => {
    if (readOnlyRef.current) return;
    const entry = futureRef.current.pop();
    if (!entry) return;
    applyOp(entry.op);
    sendOp(entry.op);
    pastRef.current.push(entry);
    notifyHistory();
  };

  const deleteSelected = () => {
    if (!selRef.current.size) return;
    const ids = [...selRef.current];
    selRef.current.clear();
    notifySelection();
    localOp({ type: "delete", ids });
  };

  const clearAll = () => {
    if (!docRef.current.length) return;
    const entry = pastRef.current.length;
    localOp({ type: "restore", objects: [] });
    propsRef.current.onToast?.({
      message: "Canvas cleared",
      action: entry ? { label: "Undo", onClick: () => undo() } : null,
    });
  };

  const loadTemplate = (id) => {
    const objects = buildTemplate(id).map(clone);
    setEmptyDismissed(true);
    if (!objects.length) return;
    demoTitleRef.current = TEMPLATES.find(t => t.id === id)?.name;
    localOp({ type: "restore", objects });
    setTimeout(() => fitView(), 40);
  };

  /* --------------------------- selection actions -------------------------- */
  const applyStyle = (next) => {
    propsRef.current.onSettings?.(next, { sync: true });
    const ids = [...selRef.current];
    if (!ids.length) return;
    const base = {};
    if (typeof next.color === "string") base.stroke = next.color;
    if (Object.prototype.hasOwnProperty.call(next, "fill")) base.fill = next.fill;
    if (Number.isFinite(next.sw)) base.sw = next.sw;
    if (Number.isFinite(next.fs)) base.fs = next.fs;
    const updates = [];
    for (const id of ids) {
      const o = docRef.current.find((d) => d.id === id);
      const props = { ...base };
      if (o && isArrow(o)) {
        if (next.route === "straight" || next.route === "elbow") props.route = next.route;
        if (typeof next.dash === "string") props.dash = next.dash;
        if (typeof next.bothEnds === "boolean") props.headStart = next.bothEnds;
      }
      if (Object.keys(props).length) updates.push({ id, props });
    }
    if (!updates.length) return;
    localOp({ type: "update", updates });
    draw();
  };

  const cloneWithOffset = (source, dx, dy) => {
    const idMap = new Map();
    for (const o of source) {
      if (isBoxLike(o)) idMap.set(o.id, newObjectId());
    }
    return source.map((o) => {
      const c = clone(o);
      c.id = newObjectId();
      if (isBoxLike(o)) {
        c.x = o.x + dx;
        c.y = o.y + dy;
      } else if (isArrow(o)) {
        const shift = (a) => {
          if (!a) return a;
          if (a.id) return { ...a, id: idMap.get(a.id) || a.id };
          return { x: a.x + dx, y: a.y + dy };
        };
        c.from = shift(o.from);
        c.to = shift(o.to);
      } else if (o.type === "pen") {
        c.points = o.points.map(([x, y]) => [x + dx, y + dy]);
      }
      return c;
    });
  };

  const copySelection = () => {
    const ids = selRef.current;
    if (!ids.size) return;
    clipboardRef.current = docRef.current.filter((o) => ids.has(o.id)).map(clone);
    pasteCountRef.current = 0;
    propsRef.current.onToast?.({
      message: `Copied ${clipboardRef.current.length} object${clipboardRef.current.length === 1 ? "" : "s"}`,
    });
  };

  const pasteClipboard = () => {
    if (!clipboardRef.current.length) return;
    pasteCountRef.current += 1;
    const offset = 20 * pasteCountRef.current;
    const objects = cloneWithOffset(clipboardRef.current, offset, offset);
    localOp({ type: "add", objects });
    select(objects.map((o) => o.id));
    draw();
  };

  const duplicateSelection = () => {
    const ids = selRef.current;
    if (!ids.size) return;
    const source = docRef.current.filter((o) => ids.has(o.id)).map(clone);
    const objects = cloneWithOffset(source, 20, 20);
    localOp({ type: "add", objects });
    select(objects.map((o) => o.id));
    draw();
  };

  const selectAll = () => {
    select(docRef.current.map((o) => o.id));
    draw();
  };

  const reorderSelection = (mode) => {
    const ids = new Set(selRef.current);
    if (!ids.size) return;
    const doc = docRef.current;
    let next = doc.slice();
    if (mode === "front") {
      next = [...doc.filter((o) => !ids.has(o.id)), ...doc.filter((o) => ids.has(o.id))];
    } else if (mode === "back") {
      next = [...doc.filter((o) => ids.has(o.id)), ...doc.filter((o) => !ids.has(o.id))];
    } else if (mode === "forward") {
      for (let i = next.length - 2; i >= 0; i--) {
        if (ids.has(next[i].id) && !ids.has(next[i + 1].id)) {
          [next[i], next[i + 1]] = [next[i + 1], next[i]];
        }
      }
    } else if (mode === "backward") {
      for (let i = 1; i < next.length; i++) {
        if (ids.has(next[i].id) && !ids.has(next[i - 1].id)) {
          [next[i], next[i - 1]] = [next[i - 1], next[i]];
        }
      }
    }
    if (next.every((o, i) => o === doc[i])) return;
    localOp({ type: "restore", objects: next.map(clone) });
    draw();
  };

  const nudge = (dx, dy) => {
    const ids = [...selRef.current];
    if (!ids.length) return;
    const updates = [];
    for (const id of ids) {
      const o = docRef.current.find((d) => d.id === id);
      if (!o) continue;
      if (isBoxLike(o)) {
        updates.push({ id, props: { x: o.x + dx, y: o.y + dy } });
      } else if (isArrow(o)) {
        const from = o.from && !o.from.id ? { ...o.from, x: o.from.x + dx, y: o.from.y + dy } : o.from;
        const to = o.to && !o.to.id ? { ...o.to, x: o.to.x + dx, y: o.to.y + dy } : o.to;
        updates.push({ id, props: { from, to } });
      } else if (o.type === "pen") {
        updates.push({ id, props: { points: o.points.map(([x, y]) => [x + dx, y + dy]) } });
      }
    }
    if (updates.length) localOp({ type: "update", updates });
    draw();
  };

  /* ------------------------------- comments ------------------------------- */
  const addComment = (text) => {
    if (!commentDraft || !text.trim()) return;
    const comment = {
      id: newObjectId(),
      x: commentDraft.x,
      y: commentDraft.y,
      text: text.trim(),
      author: profileRef.current.name || "Guest",
      color: profileRef.current.color || "#4cb2ff",
      created: Date.now(),
      resolved: false,
      replies: [],
    };
    const op = { type: "comment-add", comment };
    applyOp(op);
    sendOp(op);
    setCommentDraft(null);
    setActiveComment(comment.id);
    setCommentsOpen(true);
    setReplyText("");
  };

  const replyToComment = (threadId, text) => {
    if (!text.trim()) return;
    const reply = {
      id: newObjectId(),
      text: text.trim(),
      author: profileRef.current.name || "Guest",
      color: profileRef.current.color || "#4cb2ff",
      created: Date.now(),
    };
    const op = { type: "comment-reply", threadId, reply };
    applyOp(op);
    sendOp(op);
    setReplyText("");
  };

  const resolveComment = (threadId, resolved) => {
    const op = { type: "comment-resolve", threadId, resolved };
    applyOp(op);
    sendOp(op);
  };

  const removeComment = (threadId) => {
    const op = { type: "comment-delete", threadId };
    applyOp(op);
    sendOp(op);
    setActiveComment((current) => (current === threadId ? null : current));
  };

  /* ------------------------------- snapping ------------------------------- */
  const snappingOn = (e) => !e.altKey && toolboxRef.current.settings.snap !== false;

  const snapMove = (dx, dy, drag, e) => {
    const guides = { x: [], y: [] };
    if (!snappingOn(e)) return { dx, dy, guides };
    const doc = docRef.current;
    const ids = new Set(drag.ids);
    const primaryId = drag.ids.find((id) => {
      const o = doc.find((d) => d.id === id);
      return o && isBoxLike(o);
    });
    if (!primaryId) return { dx, dy, guides };
    const start = drag.snap[primaryId];
    const obj = doc.find((d) => d.id === primaryId);
    if (!start || !obj) return { dx, dy, guides };

    const threshold = 7 / camRef.current.z;
    const myXs = [start.x + dx, start.x + dx + start.w / 2, start.x + dx + start.w];
    const myYs = [start.y + dy, start.y + dy + start.h / 2, start.y + dy + start.h];
    let bestX = null;
    let bestY = null;

    for (const other of doc) {
      if (ids.has(other.id) || !isBoxLike(other)) continue;
      const b = objectBounds(other, doc);
      const oxs = [b.x, b.x + b.w / 2, b.x + b.w];
      const oys = [b.y, b.y + b.h / 2, b.y + b.h];
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
          const dxEdge = oxs[j] - myXs[i];
          if (Math.abs(dxEdge) <= threshold && (!bestX || Math.abs(dxEdge) < Math.abs(bestX.d))) {
            bestX = { d: dxEdge, line: oxs[j] };
          }
          const dyEdge = oys[j] - myYs[i];
          if (Math.abs(dyEdge) <= threshold && (!bestY || Math.abs(dyEdge) < Math.abs(bestY.d))) {
            bestY = { d: dyEdge, line: oys[j] };
          }
        }
      }
    }

    if (bestX) {
      dx += bestX.d;
      guides.x.push(bestX.line);
    } else {
      const step = GRID_STEP / 2;
      const target = Math.round((start.x + dx) / step) * step;
      dx += target - (start.x + dx);
    }
    if (bestY) {
      dy += bestY.d;
      guides.y.push(bestY.line);
    } else {
      const step = GRID_STEP / 2;
      const target = Math.round((start.y + dy) / step) * step;
      dy += target - (start.y + dy);
    }
    return { dx, dy, guides };
  };

  const snapBox = (b, e) => {
    if (!snappingOn(e)) return b;
    const step = GRID_STEP / 2;
    const left = Math.round(b.x / step) * step;
    const top = Math.round(b.y / step) * step;
    const right = Math.round((b.x + b.w) / step) * step;
    const bottom = Math.round((b.y + b.h) / step) * step;
    return {
      x: left,
      y: top,
      w: Math.max(MIN_SIZE, right - left),
      h: Math.max(MIN_SIZE, bottom - top),
    };
  };

  /* ------------------------------ text editor ---------------------------- */
  const fitText = (obj) => {
    if (obj.type !== "text") return;
    measureCtx.font = `600 ${obj.fs || 16}px "Segoe UI", system-ui, sans-serif`;
    const lines = obj.text ? obj.text.split("\n") : [" "];
    let widest = 0;
    for (const l of lines) widest = Math.max(widest, measureCtx.measureText(l).width);
    obj.w = Math.max(60, widest + 16);
    const lineH = (obj.fs || 16) * 1.35;
    obj.h = Math.max(26, lines.length * lineH + 12);
  };

  const openEditing = (id, isNew, opts = {}) => {
    const obj = docRef.current.find((d) => d.id === id);
    if (!obj) return;
    const field = opts.field || "text";
    const previous = field === "label" ? obj.label || "" : obj.text || "";
    const ed = {
      id,
      isNew,
      field,
      keep: !!opts.keep,
      value: field === "label" ? previous : isNew ? "" : previous,
      prevText: previous,
      world: clone(objectBounds(obj, docRef.current)),
    };
    editRef.current = ed;
    setEditing({ ...ed });
    sendPresence([...selRef.current], id);
  };

  const commitEditing = () => {
    const ed = editRef.current;
    if (!ed) return;
    editRef.current = null;
    setEditing(null);
    sendPresence([...selRef.current], null);
    const obj = docRef.current.find((d) => d.id === ed.id);
    if (!obj) return;
    const value = (ed.value || "").trim();
    if (ed.field === "label") {
      if (value === ed.prevText) {
        draw();
        return;
      }
      obj.label = value;
      localOp({ type: "update", updates: [{ id: ed.id, props: { label: value } }] });
      draw();
      return;
    }
    if (ed.isNew) {
      if (!value && !ed.keep) {
        docRef.current = docRef.current.filter((d) => d.id !== ed.id);
        select([]);
        draw();
        return;
      }
      obj.text = value;
      fitText(obj);
      select([ed.id]);
      localOp({ type: "add", objects: [clone(obj)] });
    } else {
      if (value === ed.prevText) { draw(); return; }
      obj.text = value;
      fitText(obj);
      localOp({ type: "update", updates: [{ id: ed.id, props: { text: obj.text, h: obj.h, w: obj.w } }] });
    }
  };

  const cancelEditing = () => {
    const ed = editRef.current;
    if (!ed) return;
    editRef.current = null;
    setEditing(null);
    sendPresence([...selRef.current], null);
    if (ed.isNew) {
      docRef.current = docRef.current.filter((d) => d.id !== ed.id);
      select([]);
      draw();
    }
  };

  const onEditKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      commitEditing();
    } else if (e.key === "Escape") {
      e.preventDefault();
      cancelEditing();
    }
  };

  /* ---------------------------- pointer input ---------------------------- */
  const commitIfEditing = () => {
    if (editRef.current) {
      commitEditing();
      return true;
    }
    return false;
  };

  useEffect(() => {
    if (tool !== TOOLS.SELECT) setEmptyDismissed(true);
  }, [tool]);

  const canvasPointerDown = (e) => {
    if (!readOnly) setEmptyDismissed(true);
    if (e.button === 2) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);

    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    pointersRef.current.set(e.pointerId, { x: sx, y: sy });

    if (pointersRef.current.size === 2) {
      const [a, b] = [...pointersRef.current.values()];
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      pinchRef.current = {
        dist: Math.max(dist, 1),
        cam: { ...camRef.current },
        world: s2w(cx, cy),
        cx,
        cy,
      };
      dragRef.current = null;
      return;
    }
    if (pinchRef.current) return;

    if (commitIfEditing()) return;
    guidesRef.current = { x: [], y: [] };

    const world = s2w(sx, sy);
    const t = readOnlyRef.current ? TOOLS.SELECT : toolboxRef.current.tool;
    const doc = docRef.current;

    if (e.button === 1 || t === TOOLS.HAND || spaceRef.current) {
      dragRef.current = { mode: "pan", startS: [sx, sy], startCam: { ...camRef.current } };
      return;
    }

    if (readOnlyRef.current) {
      // View-only: allow selecting to inspect, but never mutate.
      const hit = objectAt(doc, world[0], world[1]);
      select(hit ? [hit.id] : []);
      notifySelection();
      draw();
      return;
    }

    if (t === TOOLS.COMMENT) {
      select([]);
      setActiveComment(null);
      setCommentDraft({ x: world[0], y: world[1], text: "" });
      draw();
      return;
    }

    if (t === TOOLS.SELECT) {
      if (selRef.current.size === 1) {
        const so = doc.find((d) => selRef.current.has(d.id));
        const dir = so && handleAt(so, doc, world[0], world[1], camRef.current.z);
        if (dir) {
          dragRef.current = {
            mode: "resize",
            dir,
            id: so.id,
            startWorld: world,
            start: clone(objectBounds(so, doc)),
          };
          return;
        }
      }
      const hit = objectAt(doc, world[0], world[1]);
      if (hit) {
        if (e.shiftKey) {
          if (selRef.current.has(hit.id)) selRef.current.delete(hit.id);
          else selRef.current.add(hit.id);
          select([...selRef.current]);
        } else if (!selRef.current.has(hit.id)) {
          select([hit.id]);
        }
        const ids = [...selRef.current];
        if (!ids.length) {
          draw();
          return;
        }
        dragRef.current = {
          mode: "move",
          startWorld: world,
          ids,
          appliedDx: 0,
          appliedDy: 0,
          snap: Object.fromEntries(
            ids.map((id) => {
              const o = doc.find((d) => d.id === id);
              return [id, clone(o)];
            })
          ),
          lastSend: 0,
        };
      } else {
        if (!e.shiftKey) select([]);
        dragRef.current = { mode: "rubber", startWorld: world, curWorld: world, base: new Set(selRef.current) };
      }
      notifySelection();
      draw();
      return;
    }

    const st = toolboxRef.current.settings;
    if (t === TOOLS.PEN) {
      draftRef.current = {
        ...mkObject("pen"),
        sw: st.sw,
        stroke: st.color,
        points: [[world[0], world[1]]],
      };
      dragRef.current = { mode: "pen" };
      draw();
      return;
    }
    if (t === TOOLS.TEXT) {
      const obj = {
        ...mkObject("text", { x: world[0], y: world[1] - 14, w: 120, h: 28, stroke: st.color }),
      };
      docRef.current.push(obj);
      openEditing(obj.id, true);
      draw();
      return;
    }
    if (t === TOOLS.ARROW || t === TOOLS.LINE) {
      draftRef.current = {
        ...mkObject(t === TOOLS.LINE ? "line" : "arrow"),
        head: t === TOOLS.ARROW ? 1 : 0,
        headStart: st.bothEnds === true,
        route: t === TOOLS.LINE ? "straight" : st.route || "straight",
        dash: st.dash || undefined,
        stroke: st.color,
        sw: st.sw,
        from: anchorFromPoint(doc, world[0], world[1]),
        to: { x: world[0], y: world[1] },
      };
      dragRef.current = { mode: "arrow" };
      draw();
      return;
    }
    // shape tools
    const [dw, dh] = DEFAULT_SIZES[t] || [120, 50];
    draftRef.current = {
      ...mkObject(t),
      x: world[0],
      y: world[1],
      w: dw,
      h: dh,
      stroke: st.color,
      fill: st.fill,
      sw: st.sw,
    };
    dragRef.current = { mode: "create", startWorld: world, type: t };
    draw();
  };

  const HANDLE_CURSORS = {
    nw: "nwse-resize",
    se: "nwse-resize",
    ne: "nesw-resize",
    sw: "nesw-resize",
    n: "ns-resize",
    s: "ns-resize",
    e: "ew-resize",
    w: "ew-resize",
  };

  const updateHoverCursor = (world) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (toolboxRef.current.tool !== TOOLS.SELECT || spaceRef.current) {
      canvas.style.cursor = "";
      return;
    }
    const doc = docRef.current;
    if (selRef.current.size === 1) {
      const so = doc.find((d) => selRef.current.has(d.id));
      const dir = so && handleAt(so, doc, world[0], world[1], camRef.current.z);
      if (dir) {
        canvas.style.cursor = HANDLE_CURSORS[dir] || "default";
        return;
      }
    }
    canvas.style.cursor = objectAt(doc, world[0], world[1]) ? "move" : "";
  };

  const windowPointerMove = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: sx, y: sy });
    }
    const pinch = pinchRef.current;
    if (pinch && pointersRef.current.size >= 2) {
      const [a, b] = [...pointersRef.current.values()];
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const factor = dist / pinch.dist;
      const cam = camRef.current;
      const nz = clamp(pinch.cam.z * factor, ZOOM_MIN, ZOOM_MAX);
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      cam.z = nz;
      cam.x = cx - pinch.world[0] * nz;
      cam.y = cy - pinch.world[1] * nz;
      draw();
      return;
    }
    const inside = e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
    const world = s2w(sx, sy);
    if (inside) {
      lastCursorWorldRef.current = world;
      sendCursor(world[0], world[1]);
    } else sendCursor(null, null);

    const drag = dragRef.current;
    if (!drag) {
      updateHoverCursor(world);
      return;
    }
    const doc = docRef.current;
    const cam = camRef.current;

    switch (drag.mode) {
      case "pan": {
        cam.x = drag.startCam.x + (sx - drag.startS[0]);
        cam.y = drag.startCam.y + (sy - drag.startS[1]);
        draw();
        break;
      }
      case "rubber": {
        drag.curWorld = world;
        scheduleDraw();
        break;
      }
      case "move": {
        let dx = world[0] - drag.startWorld[0];
        let dy = world[1] - drag.startWorld[1];
        if (e.shiftKey) {
          Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
        }
        const snapped = snapMove(dx, dy, drag, e);
        dx = snapped.dx;
        dy = snapped.dy;
        guidesRef.current = snapped.guides;
        const ids = new Set(drag.ids);
        for (const o of doc) {
          if (!ids.has(o.id)) continue;
          if (isBoxLike(o)) {
            const s = drag.snap[o.id];
            o.x = s.x + dx;
            o.y = s.y + dy;
          } else if (isArrow(o)) {
            const s = drag.snap[o.id];
            if (s.from && !s.from.id) o.from = { ...s.from, x: s.from.x + dx, y: s.from.y + dy };
            if (s.to && !s.to.id) o.to = { ...s.to, x: s.to.x + dx, y: s.to.y + dy };
          } else if (o.type === "pen") {
            const s = drag.snap[o.id];
            o.points = s.points.map(([px, py]) => [px + dx, py + dy]);
          }
        }
        drag.appliedDx = dx;
        drag.appliedDy = dy;
        const now = performance.now();
        if (now - (drag.lastSend || 0) > 90) {
          drag.lastSend = now;
          sendOpsFor(drag.ids);
        }
        scheduleDraw();
        break;
      }
      case "resize": {
        const o = doc.find((d) => d.id === drag.id);
        if (!o) break;
        resizeTo(o, snapBox(computeResize(drag.dir, drag.start, drag.startWorld, world), e));
        const now = performance.now();
        if (now - (drag.lastSend || 0) > 90) {
          drag.lastSend = now;
          sendOpsFor([o.id]);
        }
        scheduleDraw();
        break;
      }
      case "create": {
        const d = draftRef.current;
        Object.assign(d, snapRect(drag.startWorld, world));
        scheduleDraw();
        break;
      }
      case "arrow": {
        const d = draftRef.current;
        d.to = anchorFromPoint(doc, world[0], world[1]);
        scheduleDraw();
        break;
      }
      case "pen": {
        const d = draftRef.current;
        const pts = d.points;
        const last = pts[pts.length - 1];
        const minStep = 2.5 / cam.z;
        if (Math.abs(world[0] - last[0]) + Math.abs(world[1] - last[1]) > minStep) {
          pts.push([world[0], world[1]]);
        }
        scheduleDraw();
        break;
      }
      default:
        break;
    }
  };

  const sendLiveUpdates = (ids) => sendOpsFor(ids);

  const sendOpsFor = (ids) => {
    const doc = docRef.current;
    const updates = [];
    for (const id of ids) {
      const o = doc.find((d) => d.id === id);
      if (o) updates.push({ id, props: stateOf(o) });
    }
    if (updates.length) sendOp({ type: "update", updates });
  };

  const windowPointerUp = (e) => {
    pointersRef.current.delete(e.pointerId);
    if (pinchRef.current && pointersRef.current.size < 2) {
      pinchRef.current = null;
      return;
    }
    guidesRef.current = { x: [], y: [] };
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    const canvas = canvasRef.current;
    const doc = docRef.current;
    const rect = canvas.getBoundingClientRect();
    const world = s2w(e.clientX - rect.left, e.clientY - rect.top);
    const cam = camRef.current;

    switch (drag.mode) {
      case "rubber": {
        const r = snapRect(drag.startWorld, world);
        if (r.w < 2 && r.h < 2) {
          select([...drag.base]);
        } else {
          const hits = objectsInRect(doc, r).map((o) => o.id);
          select(e.shiftKey ? [...new Set([...drag.base, ...hits])] : hits);
        }
        notifySelection();
        break;
      }
      case "move": {
        if (drag.ids.length && (drag.appliedDx || drag.appliedDy)) {
          const inverse = {
            type: "update",
            updates: drag.ids.map((id) => ({ id, props: stateOf(drag.snap[id]) })),
          };
          const op = {
            type: "update",
            updates: drag.ids.map((id) => {
              const o = doc.find((d) => d.id === id);
              return { id, props: stateOf(clone(o)) };
            }),
          };
          recordOp(op, inverse);
        }
        break;
      }
      case "resize": {
        const o = doc.find((d) => d.id === drag.id);
        if (o) {
          const before = drag.start;
          const props = stateOf(o);
          recordOp(
            { type: "update", updates: [{ id: o.id, props }] },
            { type: "update", updates: [{ id: o.id, props: { x: before.x, y: before.y, w: before.w, h: before.h } }] }
          );
        }
        break;
      }
      case "create": {
        const d = draftRef.current;
        draftRef.current = null;
        if (d) {
          let tiny = d.w < 6 || d.h < 6;
          if (tiny) {
            const [dw, dh] = DEFAULT_SIZES[drag.type] || [130, 50];
            d.x = drag.startWorld[0] - dw / 2;
            d.y = drag.startWorld[1] - dh / 2;
            d.w = dw;
            d.h = dh;
          }
          d.text = "";
          doc.push(d);
          openEditing(d.id, true, { keep: true });
        }
        break;
      }
      case "arrow": {
        const d = draftRef.current;
        draftRef.current = null;
        if (d) {
          const [x1, y1] = resolveAnchor(d.from, doc);
          const [x2, y2] = resolveAnchor(d.to, doc);
          const len = Math.hypot(x2 - x1, y2 - y1);
          if (len >= 10) {
            recordOp({ type: "add", objects: [clone(d)] }, { type: "delete", ids: [d.id] });
          }
        }
        break;
      }
      case "pen": {
        const d = draftRef.current;
        draftRef.current = null;
        if (d && d.points.length > 1) {
          recordOp({ type: "add", objects: [clone(d)] }, { type: "delete", ids: [d.id] });
        }
        break;
      }
      default:
        break;
    }
    draw();
  };

  const canvasDoubleClick = (e) => {
    if (editRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const world = s2w(e.clientX - rect.left, e.clientY - rect.top);
    const hit = objectAt(docRef.current, world[0], world[1]);
    if (hit && isArrow(hit)) {
      select([hit.id]);
      openEditing(hit.id, false, { field: "label" });
    } else if (hit && isBoxLike(hit)) {
      select([hit.id]);
      openEditing(hit.id, false);
    } else if (!hit) {
      // double click on empty space = deselect
      select([]);
    }
  };

  /* ----------------------------- keyboard -------------------------------- */
  const windowKeyDown = (e) => {
    const tag = (e.target?.tagName || "").toLowerCase();
    const typing = tag === "input" || tag === "textarea";
    const meta = e.ctrlKey || e.metaKey;

    if (e.key === "Escape" && !typing && !document.querySelector('[role="dialog"]')) setEmptyDismissed(true);
    if (e.code === "Space" && tag === "button") return;
    if (e.code === "Space" && !typing) {
      e.preventDefault();
      if (!spaceRef.current) {
        spaceRef.current = true;
        setSpaceDown(true);
      }
      return;
    }

    if (typing) {
      if (e.key === "Escape" && e.target === editAreaRef.current) onEditKeyDown(e);
      return;
    }
    if (readOnlyRef.current) {
      if (meta) {
        const rk = e.key.toLowerCase();
        if (rk === "0") { e.preventDefault(); fitView(); }
        else if (rk === "=" || rk === "+") { e.preventDefault(); zoomAtCenter(1 + ZOOM_STEP); }
        else if (rk === "-") { e.preventDefault(); zoomAtCenter(1 - ZOOM_STEP); }
      }
      return;
    }
    if (meta) {
      const k = e.key.toLowerCase();
      if (k === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if (k === "y") { e.preventDefault(); redo(); }
      else if (k === "c") { e.preventDefault(); copySelection(); }
      else if (k === "v") { e.preventDefault(); pasteClipboard(); }
      else if (k === "d") { e.preventDefault(); duplicateSelection(); }
      else if (k === "a") { e.preventDefault(); selectAll(); }
      else if (k === "0") { e.preventDefault(); fitView(); }
      else if (k === "=" || k === "+") { e.preventDefault(); zoomAtCenter(1 + ZOOM_STEP); }
      else if (k === "-") { e.preventDefault(); zoomAtCenter(1 - ZOOM_STEP); }
      return;
    }
    switch (e.key) {
      case "Delete":
      case "Backspace":
        e.preventDefault();
        deleteSelected();
        break;
      case "ArrowLeft":
      case "ArrowRight":
      case "ArrowUp":
      case "ArrowDown": {
        if (!selRef.current.size) break;
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        if (e.key === "ArrowLeft") nudge(-step, 0);
        else if (e.key === "ArrowRight") nudge(step, 0);
        else if (e.key === "ArrowUp") nudge(0, -step);
        else nudge(0, step);
        break;
      }
      case "[":
        e.preventDefault();
        reorderSelection(e.shiftKey ? "back" : "backward");
        break;
      case "]":
        e.preventDefault();
        reorderSelection(e.shiftKey ? "front" : "forward");
        break;
      case "Escape":
        if (dragRef.current?.mode === "move" || dragRef.current?.mode === "resize") dragRef.current = null;
        else select([]);
        notifySelection();
        draw();
        break;
      case "Enter": {
        // Enter on selection = rename
        if (selRef.current.size === 1) {
          const o = docRef.current.find((d) => selRef.current.has(d.id));
          if (o && isArrow(o)) { e.preventDefault(); openEditing(o.id, false, { field: "label" }); }
          else if (isBoxLike(o)) { e.preventDefault(); openEditing(o.id, false); }
        }
        break;
      }
      default: {
        const map = {
          v: TOOLS.SELECT, h: TOOLS.HAND, p: TOOLS.PEN,
          r: TOOLS.RECT, s: TOOLS.ROUNDED, o: TOOLS.ELLIPSE,
          d: TOOLS.DIAMOND, b: TOOLS.DB, a: TOOLS.ARROW, l: TOOLS.LINE, t: TOOLS.TEXT,
          c: TOOLS.COMMENT,
        };
        const t = map[e.key.toLowerCase()];
        if (t) propsRef.current.onTool?.(t);
      }
    }
  };

  const zoomAtCenter = (factor) => {
    const { w, h } = hostSize();
    zoomAt(w / 2, h / 2, factor);
  };

  const fitView = () => {
    initCamera();
    draw();
  };

  /* ----------------------------- export/import --------------------------- */
  const download = (href, name) => {
    const a = document.createElement("a");
    a.href = href;
    a.download = name;
    a.click();
  };
  const exportJSONFile = () => {
    const blob = new Blob([JSON.stringify({ version: 2, objects: docRef.current })], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    download(url, `diagram_${Date.now()}.json`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const exportPNGFile = () => {
    if (!docRef.current.length) return;
    const background = darkRef.current ? "#15171c" : "#ffffff";
    download(exportPNG(docRef.current, { background, dark: darkRef.current }), `diagram_${Date.now()}.png`);
  };
  const exportSVGFile = () => {
    if (!docRef.current.length) return;
    const background = darkRef.current ? "#15171c" : "#ffffff";
    const svg = exportSVG(docRef.current, { background, dark: darkRef.current });
    const blob = new Blob([svg], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    download(url, `diagram_${Date.now()}.svg`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const copyPNGFile = async () => {
    if (!docRef.current.length) return;
    const background = darkRef.current ? "#15171c" : "#ffffff";
    const dataUrl = exportPNG(docRef.current, { background, dark: darkRef.current });
    try {
      const blob = await (await fetch(dataUrl)).blob();
      if (navigator.clipboard?.write && typeof window.ClipboardItem !== "undefined") {
        await navigator.clipboard.write([new window.ClipboardItem({ "image/png": blob })]);
        propsRef.current.onToast?.({ message: "Image copied to clipboard" });
      } else {
        throw new Error("Clipboard images unsupported");
      }
    } catch {
      propsRef.current.onToast?.({ message: "Couldn't copy image — use Export PNG instead." });
    }
  };
  const importFile = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        const objects = Array.isArray(parsed)
          ? importLegacy(parsed)
          : (parsed.objects || []).map(clone);
        if (objects.length) {
          localOp({ type: "restore", objects });
          setTimeout(fitView, 30);
          propsRef.current.onToast?.({ message: `Imported ${objects.length} object${objects.length === 1 ? "" : "s"}` });
        }
      } catch {
        propsRef.current.onToast?.({ message: "Could not read that file." });
      }
    };
    reader.readAsText(file);
  };

  /* --------------------------------- api --------------------------------- */
  useEffect(() => {
    if (!apiRef) return undefined;
    apiRef.current = {
      zoomIn: () => zoomAtCenter(1 + ZOOM_STEP),
      zoomOut: () => zoomAtCenter(1 - ZOOM_STEP),
      fit: fitView,
      undo,
      redo,
      clearAll,
      deleteSelected,
      applyStyle,
      duplicate: duplicateSelection,
      copy: copySelection,
      paste: pasteClipboard,
      selectAll,
      bringToFront: () => reorderSelection("front"),
      sendToBack: () => reorderSelection("back"),
      bringForward: () => reorderSelection("forward"),
      sendBackward: () => reorderSelection("backward"),
      focusPeer: (id) => {
        const p = peersRef.current[id];
        if (!p || p.x == null) return;
        const { w, h } = hostSize();
        const z = camRef.current.z;
        camRef.current.x = w / 2 - p.x * z;
        camRef.current.y = h / 2 - p.y * z;
        draw();
      },
      react: (emoji) => {
        const p = lastCursorWorldRef.current || [0, 0];
        sendReaction(emoji, p[0], p[1]);
      },
      exportJSON: exportJSONFile,
      exportPNG: exportPNGFile,
      exportSVG: exportSVGFile,
      copyPNG: copyPNGFile,
      importFile,
      loadTemplate,
    };
    return undefined;
  });

  /* ------------------------------- wheel --------------------------------- */
  useEffect(() => {
    const canvas = canvasRef.current;
    const onWheel = (e) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      if (e.ctrlKey || e.metaKey) {
        const factor = clamp(1 - e.deltaY * 0.002, 0.85, 1.25);
        zoomAt(sx, sy, factor);
      } else {
        camRef.current.x -= e.deltaX;
        camRef.current.y -= e.deltaY;
        draw();
      }
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ------------------------------ listeners ------------------------------ */
  useEffect(() => {
    const canvas = canvasRef.current;
    requestAnimationFrame(() => { if (!camRef.current.initialized) initCamera(); draw(); });
    canvas.addEventListener("dblclick", canvasDoubleClick);
    window.addEventListener("pointermove", windowPointerMove);
    window.addEventListener("pointerup", windowPointerUp);
    window.addEventListener("keydown", windowKeyDown);
    const cancelPointer = (e) => {
      pointersRef.current.delete(e.pointerId);
      if (pointersRef.current.size < 2) pinchRef.current = null;
      dragRef.current = null;
    };
    window.addEventListener("pointercancel", cancelPointer);
    const releaseSpace = (e) => {
      if (e.type === "blur" || e.code === "Space") {
        spaceRef.current = false;
        setSpaceDown(false);
      }
    };
    window.addEventListener("keyup", releaseSpace);
    window.addEventListener("blur", releaseSpace);
    const ro = new ResizeObserver(() => {
      if (!camRef.current.initialized) initCamera();
      scheduleDraw();
    });
    ro.observe(canvas);
    return () => {
      canvas.removeEventListener("dblclick", canvasDoubleClick);
      window.removeEventListener("pointermove", windowPointerMove);
      window.removeEventListener("pointerup", windowPointerUp);
      window.removeEventListener("pointercancel", cancelPointer);
      window.removeEventListener("keydown", windowKeyDown);
      window.removeEventListener("keyup", releaseSpace);
      window.removeEventListener("blur", releaseSpace);
      ro.disconnect();
      clearTimeout(minimapTimerRef.current);
      minimapTimerRef.current = null;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* -------------------------------- collab ------------------------------- */
  useEffect(() => {
    let disposed = false;
    if (STATIC_DEMO) {
      if (demoInitRef.current === room) return undefined;
      demoInitRef.current = room;
      if (demoSaveTimerRef.current) {
        clearTimeout(demoSaveTimerRef.current);
        demoSaveTimerRef.current = null;
      }
      let saved = null;
      try {
        saved = JSON.parse(localStorage.getItem(`sdc:demo:${room}`) || "null");
      } catch {
        /* corrupt or unavailable storage */
      }
      demoTitleRef.current = saved?.title || "";
      docRef.current = (saved?.objects || []).map(clone);
      setComments(saved?.comments || []);
      pastRef.current = [];
      futureRef.current = [];
      selRef.current.clear();
      initCamera();
      setDocCount(docRef.current.length);
      propsRef.current.onStatus?.("local");
      notifySelection();
      notifyHistory();
      draw();
      return () => {
        disposed = true;
      };
    }
    connectCollab({
      roomId: room,
      name: profile.name,
      color: profile.color,
      onInit: ({ doc, comments, reconnect, queuedOps }) => {
        if (disposed) return;
        if (!doc.length && docRef.current.length) {
          // Server has no snapshot but we do (restart or pre-connect edits):
          // publish ours rather than accepting an empty canvas.
          sendOp({ type: "restore", objects: docRef.current });
        } else {
          docRef.current = (doc || []).map(clone);
          setComments(comments || []);
          pastRef.current = [];
          futureRef.current = [];
          selRef.current.clear();
          initCamera();
        }
        setDocCount(docRef.current.length);
        sendPresence([...selRef.current], editRef.current?.id || null);
        if (reconnect) {
          if (queuedOps) {
            propsRef.current.onStatus?.(`resyncing ${queuedOps} edit${queuedOps === 1 ? "" : "s"}`);
            setTimeout(() => propsRef.current.onStatus?.("connected"), 900);
          } else {
            propsRef.current.onStatus?.("connected");
          }
        }
        notifySelection();
        notifyHistory();
        draw();
      },
      onOp: (op) => {
        if (disposed) return;
        applyOp(op);
      },
      onCursor: (id, x, y) => {
        if (disposed) return;
        setPeers((prev) => ({ ...prev, [id]: { ...prev[id], x, y, at: Date.now() } }));
      },
      onPeers: (fn) => {
        if (disposed) return;
        setPeers(fn);
      },
      onReaction: (msg) => {
        if (disposed) return;
        const p = peersRef.current[msg.id];
        const x = Number.isFinite(msg.x) ? msg.x : p?.x;
        const y = Number.isFinite(msg.y) ? msg.y : p?.y;
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        const reaction = {
          key: `${msg.id}-${Date.now()}-${Math.random()}`,
          emoji: msg.emoji || "👍",
          x,
          y,
        };
        setReactions((prev) => [...prev.slice(-24), reaction]);
        setTimeout(() => {
          if (!disposed) setReactions((prev) => prev.filter((r) => r.key !== reaction.key));
        }, 2600);
      },
      onStatus: (status) => {
        if (disposed) return;
        propsRef.current.onStatus?.(status);
      },
      onRejected: (error) => {
        if (disposed) return;
        propsRef.current.onToast?.({ message: `Edit rejected: ${error || "invalid op"}` });
      },
    });
    return () => {
      disposed = true;
      closeCollab();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, profile.name, profile.color]);

  // cursor layer reposition after peer list changes
  useEffect(() => {
    draw();
  }, [peers]);

  // peer list -> app (identity changes only; cursor moves are high frequency)
  const peersMetaRef = useRef("");
  useEffect(() => {
    const meta = Object.entries(peers)
      .map(([id, p]) => `${id}:${p.name || ""}:${p.color || ""}`)
      .sort()
      .join("|");
    if (meta === peersMetaRef.current) return;
    peersMetaRef.current = meta;
    propsRef.current.onPeers?.(peers);
  }, [peers]);

  // editing focus
  useEffect(() => {
    if (editing && editAreaRef.current) {
      const el = editAreaRef.current;
      el.focus();
      if (!editing.isNew) el.select();
    }
  }, [editing?.id, editing?.isNew]);

  useEffect(() => {
    if (editing) draw();
  }, [editing]);

  useEffect(() => {
    draw();
  }, [selCount]);

  useEffect(() => {
    draw();
  }, [darkCanvas]);

  // The minimap canvas is only mounted once the board has content. Paint it
  // as soon as it exists (bypassing the redraw throttle) so a reload of a
  // non-empty room doesn't leave an unpainted, transparent minimap.
  useEffect(() => {
    if (!docCount) return;
    minimapAtRef.current = performance.now() - 1000;
    drawMinimap();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docCount]);

  const peerCount = Object.keys(peers).length;
  useEffect(() => {
    if (!peerCount) return undefined;
    const timer = setInterval(() => draw(), 2000);
    return () => clearInterval(timer);
  }, [peerCount]);

  useEffect(() => {
    draw();
  }, [comments]);

  useEffect(() => {
    draw();
  }, [reactions]);

  useEffect(() => {
    setReplyText("");
  }, [activeComment]);

  const cursorClass =
    spaceDown || tool === TOOLS.HAND
      ? "grabbing"
      : tool === TOOLS.SELECT
        ? "select"
        : tool === TOOLS.TEXT
          ? "text"
          : "crosshair";

  const draftScreen = commentDraft
    ? (() => {
        const { w: hostW, h: hostH } = hostSize();
        const [sx, sy] = w2s(commentDraft.x, commentDraft.y);
        return {
          left: Math.min(Math.max(sx, 12), Math.max(12, hostW - 280)),
          top: Math.min(Math.max(sy, 12), Math.max(12, hostH - 200)),
        };
      })()
    : null;

  return (
    <div className={`canvas-host ${toolbarOpen ? "toolbar-open" : ""} ${cursorClass}`} ref={hostRef}>
      <canvas
        ref={canvasRef}
        onPointerDown={canvasPointerDown}
        onContextMenu={(e) => e.preventDefault()}
      />
      {docCount > 0 && (
        <canvas
          className="minimap"
          ref={minimapRef}
          title="Minimap — click to navigate"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture?.(e.pointerId);
            minimapNavigate(e);
          }}
          onPointerMove={minimapNavigate}
        />
      )}
      {docCount === 0 && !emptyDismissed && readOnly && (
        <div className="empty-state">
          <div className="empty-card readonly">
            <h2>Nothing here yet</h2>
            <p>This board is empty. You're viewing it in read-only mode — ask the owner for an editable link to contribute.</p>
          </div>
        </div>
      )}
      {docCount === 0 && tool === TOOLS.SELECT && !emptyDismissed && !readOnly && (
        <div className="empty-state">
          <div className="empty-card">
            <button className="tool-btn dismiss-start" title="Dismiss (Esc)" onClick={() => setEmptyDismissed(true)}>{Icon.close()}</button>
            <h2>Design your system</h2>
            <p>Start from scratch or explore an editable architecture.</p>
            <div className="template-grid">
              {TEMPLATES.map((t) => (
                <button type="button" className="template-card" key={t.id} onClick={() => loadTemplate(t.id)}>
                  <TemplatePreview id={t.id} />
                  <strong>{t.name} <span>→</span></strong>
                  <small>{t.description}</small>
                </button>
              ))}
            </div>
            <div className="empty-actions">
              <button className="primary" onClick={() => setEmptyDismissed(true)}>{Icon.plus()} Blank canvas</button>
              <button className="import-action" onClick={onImport}>{Icon.upload()} Import JSON</button>
            </div>
            {STATIC_DEMO && <RecentBoards room={room} />}
          </div>
        </div>
      )}
      <div className="cursor-layer" ref={cursorLayerRef}>
        {Object.entries(peers).map(([id, p]) => (
          <div key={id} className="cursor-mark" data-peer={id} style={{ display: "none" }}>
            <svg width="18" height="18" viewBox="0 0 12 12" fill={p.color || "#888"} stroke="#ffffff" strokeWidth="0.9">
              <path d="M1 1 L1 10 L3.8 7.4 L5.6 11 L7.3 10.3 L5.5 6.9 L9.5 6.6 Z" />
            </svg>
            <span className="cursor-name" style={{ backgroundColor: p.color || "#888" }}>
              {p.name || "Guest"}
            </span>
          </div>
        ))}
      </div>
      <div className="reaction-layer" ref={reactionLayerRef}>
        {reactions.map((r) => (
          <span className="reaction" key={r.key} data-key={r.key} style={{ display: "none" }}>
            <span>{r.emoji}</span>
          </span>
        ))}
      </div>
      <div className="comment-layer" ref={commentLayerRef}>
        {comments.map((c, i) => (
          <button
            key={c.id}
            type="button"
            data-comment={c.id}
            className={`comment-pin ${c.resolved ? "resolved" : ""} ${activeComment === c.id ? "active" : ""}`}
            style={{ display: "none" }}
            onClick={() => {
              setActiveComment(c.id);
              setCommentsOpen(true);
            }}
            title={`${c.author}: ${c.text}`}
          >
            {i + 1}
          </button>
        ))}
      </div>
      {commentDraft && draftScreen && (
        <form
          className="comment-composer"
          style={draftScreen}
          onSubmit={(e) => {
            e.preventDefault();
            addComment(commentDraft.text);
          }}
        >
          <textarea
            autoFocus
            rows={3}
            value={commentDraft.text}
            placeholder="Leave a comment…"
            onChange={(e) => setCommentDraft((d) => (d ? { ...d, text: e.target.value } : d))}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                addComment(commentDraft.text);
              } else if (e.key === "Escape") {
                e.preventDefault();
                setCommentDraft(null);
              }
            }}
          />
          <div className="composer-actions">
            <button type="submit" disabled={!commentDraft.text.trim()}>
              Comment
            </button>
            <button type="button" className="ghost" onClick={() => setCommentDraft(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {comments.length > 0 && !commentsOpen && (
        <button type="button" className="comments-toggle" onClick={() => setCommentsOpen(true)} title="Open comments">
          {Icon.comment()}
          <span>{comments.length}</span>
        </button>
      )}
      {commentsOpen && (
        <aside className="comment-panel" aria-label="Comments">
          <header className="comment-panel-head">
            <span>Comments</span>
            <button type="button" className="sel-btn" onClick={() => setCommentsOpen(false)} title="Close comments">
              {Icon.close()}
            </button>
          </header>
          <div className="comment-threads">
            {comments.length === 0 && (
              <p className="comment-empty">No comments yet. Choose the comment tool and click the canvas.</p>
            )}
            {comments.map((c) => (
              <article
                key={c.id}
                className={`comment-thread ${c.resolved ? "resolved" : ""} ${activeComment === c.id ? "active" : ""}`}
                onClick={() => setActiveComment(c.id)}
              >
                <div className="comment-meta">
                  <span className="comment-dot" style={{ backgroundColor: c.color || "#4cb2ff" }} />
                  <strong>{c.author}</strong>
                  <span className="comment-time">
                    {new Date(c.created).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </span>
                  {c.resolved && <span className="comment-resolved">Resolved</span>}
                </div>
                <p>{c.text}</p>
                {(c.replies || []).length > 0 && (
                  <div className="comment-replies">
                    {c.replies.map((r) => (
                      <div className="comment-reply" key={r.id}>
                        <div className="comment-meta">
                          <span className="comment-dot small" style={{ backgroundColor: r.color || "#4cb2ff" }} />
                          <strong>{r.author}</strong>
                        </div>
                        <p>{r.text}</p>
                      </div>
                    ))}
                  </div>
                )}
                {activeComment === c.id && (
                  <>
                    <form
                      className="comment-reply-form"
                      onClick={(e) => e.stopPropagation()}
                      onSubmit={(e) => {
                        e.preventDefault();
                        replyToComment(c.id, replyText);
                      }}
                    >
                      <input
                        value={replyText}
                        placeholder="Reply…"
                        onChange={(e) => setReplyText(e.target.value)}
                      />
                      <button type="submit" disabled={!replyText.trim()}>
                        Send
                      </button>
                    </form>
                    <div className="comment-actions" onClick={(e) => e.stopPropagation()}>
                      <button type="button" onClick={() => resolveComment(c.id, !c.resolved)}>
                        {c.resolved ? "Reopen" : "Resolve"}
                      </button>
                      <button type="button" className="danger" onClick={() => removeComment(c.id)}>
                        Delete
                      </button>
                    </div>
                  </>
                )}
              </article>
            ))}
          </div>
        </aside>
      )}
      {selCount > 0 && !readOnly && (
        <div
          className="selection-toolbar"
          ref={selToolbarRef}
          style={{ display: "none" }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="sel-styles">
            {STROKE_PRESETS.map((c) => (
              <button
                key={c}
                type="button"
                className={`sel-swatch ${settings.color === c ? "active" : ""}`}
                style={{ backgroundColor: c }}
                title={c}
                onClick={() => applyStyle({ ...settings, color: c })}
              />
            ))}
            <button
              type="button"
              className={`sel-btn ${settings.fill ? "active" : ""}`}
              title="Toggle fill"
              onClick={() => applyStyle({ ...settings, fill: settings.fill ? null : "#ffffff" })}
            >
              {settings.fill ? "•" : "○"}
            </button>
            <span className="sel-divider" />
          </div>
          <button type="button" className="sel-btn" onClick={duplicateSelection} title="Duplicate (Ctrl+D)">
            {Icon.copy()}
          </button>
          <button type="button" className="sel-btn text" onClick={() => reorderSelection("front")} title="Bring to front (])">
            Front
          </button>
          <button type="button" className="sel-btn text" onClick={() => reorderSelection("back")} title="Send to back ([)">
            Back
          </button>
          <span className="sel-divider" />
          <button type="button" className="sel-btn danger" onClick={deleteSelected} title="Delete (Del)">
            {Icon.trash()}
          </button>
        </div>
      )}
      {editing && (
        <textarea
          ref={editAreaRef}
          className="text-editor"
          value={editing.value}
          onChange={(e) => {
            const ed = editRef.current;
            if (!ed) return;
            ed.value = e.target.value;
            setEditing({ ...ed });
          }}
          onKeyDown={onEditKeyDown}
          onBlur={commitEditing}
          spellCheck={false}
          placeholder="Label…"
        />
      )}
    </div>
  );
};

export default Canvas;
