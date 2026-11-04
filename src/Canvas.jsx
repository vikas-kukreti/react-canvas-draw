import { useEffect, useRef, useState } from "react";
import { TOOLS, ZOOM_MIN, ZOOM_MAX, ZOOM_STEP, GRID_STEP, UNDO_LIMIT } from "./constants";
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
  drawObject,
  docBounds,
  exportPNG,
  importLegacy,
} from "./diagram/objects";
import { connectCollab, closeCollab, sendOp, sendCursor } from "./collab";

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
  if (isArrow(o)) return { from: clone(o.from), to: clone(o.to), head: o.head };
  return { points: o.points };
};

const Canvas = ({ tool, settings, profile, room, apiRef, onTool, onHistory, onSelect, onPeers, onStatus, onZoom }) => {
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

  const [peers, setPeers] = useState({});
  const [editing, setEditing] = useState(null);

  toolboxRef.current = { tool, settings };
  peersRef.current = peers;

  const propsRef = useRef({});
  propsRef.current = { onTool, onHistory, onSelect, onPeers, onStatus, onZoom };

  /* ------------------------------- notify ------------------------------- */
  const notifyHistory = () => {
    propsRef.current.onHistory?.({
      undo: pastRef.current.length > 0,
      redo: futureRef.current.length > 0,
    });
  };
  const notifySelection = () => propsRef.current.onSelect?.(selRef.current.size);
  const select = (ids) => {
    selRef.current = new Set(ids);
    notifySelection();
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
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, bw, bh);

    // dot grid
    const step = GRID_STEP * cam.z;
    if (step >= 9) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#dfe3ea";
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
      drawObject(ctx, o, doc);
    }
    if (draftRef.current) drawObject(ctx, draftRef.current, doc);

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
        for (const [hx, hy] of [[sx - 2, sy - 2], [sx + sw + 2, sy + sh + 2]]) {
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(hx - 4, hy - 4, 8, 8);
          ctx.strokeRect(hx - 4, hy - 4, 8, 8);
        }
      }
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

    // remote cursors
    const layer = cursorLayerRef.current;
    if (layer) {
      for (const el of layer.children) {
        const p = peersRef.current[el.dataset.peer];
        if (!p || p.x == null) { el.style.display = "none"; continue; }
        el.style.display = "block";
        const [sx, sy] = w2s(p.x, p.y, cam);
        el.style.transform = `translate(${sx}px, ${sy}px)`;
      }
    }

    positionEditor(cam);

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
    const b = obj ? objectBounds(obj, doc) : editRef.current.world;
    const [sx, sy] = w2s(b.x, b.y, cam);
    el.style.left = `${sx - 4}px`;
    el.style.top = `${sy - 3}px`;
    el.style.width = `${b.w * cam.z + 10}px`;
    el.style.height = `${Math.max(24, b.h * cam.z + 6)}px`;
    el.style.fontSize = `${(obj?.fs || 16) * cam.z}px`;
    el.style.color = obj?.stroke || "#1f2328";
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
    draw();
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
    const entry = pastRef.current.pop();
    if (!entry) return;
    applyOp(entry.inverse);
    sendOp(entry.inverse);
    futureRef.current.push(entry);
    notifyHistory();
  };

  const redo = () => {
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
    if (!window.confirm("Clear the whole diagram for everyone?")) return;
    localOp({ type: "restore", objects: [] });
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
    const ed = {
      id,
      isNew,
      keep: !!opts.keep,
      value: isNew ? "" : obj.text || "",
      prevText: obj.text || "",
      world: clone(objectBounds(obj, docRef.current)),
    };
    editRef.current = ed;
    setEditing({ ...ed });
  };

  const commitEditing = () => {
    const ed = editRef.current;
    if (!ed) return;
    editRef.current = null;
    setEditing(null);
    const obj = docRef.current.find((d) => d.id === ed.id);
    if (!obj) return;
    const value = (ed.value || "").trim();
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

  const canvasPointerDown = (e) => {
    if (e.button === 2) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    if (commitIfEditing()) return;

    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const world = s2w(sx, sy);
    const t = toolboxRef.current.tool;
    const doc = docRef.current;

    if (e.button === 1 || t === TOOLS.HAND) {
      dragRef.current = { mode: "pan", startS: [sx, sy], startCam: { ...camRef.current } };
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

  const windowPointerMove = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const inside = e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
    const world = s2w(sx, sy);
    if (inside) sendCursor(world[0], world[1]);
    else sendCursor(null, null);

    const drag = dragRef.current;
    if (!drag) return;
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
        resizeTo(o, computeResize(drag.dir, drag.start, drag.startWorld, world));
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
    if (hit && isBoxLike(hit)) {
      select([hit.id]);
      openEditing(hit.id, false);
    } else if (!hit) {
      // double click on empty space = deselect; zoom? no
      select([]);
    }
  };

  /* ----------------------------- keyboard -------------------------------- */
  const windowKeyDown = (e) => {
    const tag = (e.target?.tagName || "").toLowerCase();
    const typing = tag === "input" || tag === "textarea";
    const meta = e.ctrlKey || e.metaKey;

    if (typing) {
      if (e.key === "Escape" && e.target === editAreaRef.current) onEditKeyDown(e);
      return;
    }
    if (meta) {
      const k = e.key.toLowerCase();
      if (k === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if (k === "y") { e.preventDefault(); redo(); }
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
          if (isBoxLike(o)) { e.preventDefault(); openEditing(o.id, false); }
        }
        break;
      }
      default: {
        const map = {
          v: TOOLS.SELECT, h: TOOLS.HAND, p: TOOLS.PEN,
          r: TOOLS.RECT, s: TOOLS.ROUNDED, o: TOOLS.ELLIPSE,
          d: TOOLS.DIAMOND, b: TOOLS.DB, a: TOOLS.ARROW, l: TOOLS.LINE, t: TOOLS.TEXT,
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
    download(exportPNG(docRef.current), `diagram_${Date.now()}.png`);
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
        }
      } catch {
        window.alert("Could not read that file.");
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
      exportJSON: exportJSONFile,
      exportPNG: exportPNGFile,
      importFile,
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
    const ro = new ResizeObserver(() => {
      if (!camRef.current.initialized) initCamera();
      scheduleDraw();
    });
    ro.observe(canvas);
    return () => {
      canvas.removeEventListener("dblclick", canvasDoubleClick);
      window.removeEventListener("pointermove", windowPointerMove);
      window.removeEventListener("pointerup", windowPointerUp);
      window.removeEventListener("keydown", windowKeyDown);
      ro.disconnect();
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* -------------------------------- collab ------------------------------- */
  useEffect(() => {
    let disposed = false;
    connectCollab({
      roomId: room,
      name: profile.name,
      color: profile.color,
      onInit: ({ doc, reconnect }) => {
        if (disposed) return;
        if (reconnect && !doc.length && docRef.current.length) {
          // server lost its state (restart): republish what we have
          sendOp({ type: "restore", objects: docRef.current });
        } else {
          docRef.current = (doc || []).map(clone);
          pastRef.current = [];
          futureRef.current = [];
          selRef.current.clear();
          initCamera();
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
        setPeers((prev) => ({ ...prev, [id]: { ...prev[id], x, y } }));
      },
      onPeers: (fn) => {
        if (disposed) return;
        setPeers(fn);
      },
      onStatus: (status) => {
        if (disposed) return;
        propsRef.current.onStatus?.(status);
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

  // peer list -> app
  useEffect(() => {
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

  const cursorClass =
    tool === TOOLS.HAND ? "grabbing" : tool === TOOLS.SELECT ? "select" : tool === TOOLS.TEXT ? "text" : "crosshair";

  return (
    <div className={`canvas-host ${cursorClass}`} ref={hostRef}>
      <canvas
        ref={canvasRef}
        onPointerDown={canvasPointerDown}
        onContextMenu={(e) => e.preventDefault()}
      />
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
