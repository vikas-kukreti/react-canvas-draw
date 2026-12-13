# System Design Canvas

A collaborative, infinite canvas for developers to design system architectures in real time. Draw services, databases, queues, decisions, and connectors; pan & zoom; label everything; undo/redo; export/import. Multiple people can join the same room via a share link and see each other's cursors and edits live.

## Run locally

1. Install dependencies.

   ```bash
   npm install
   ```

2. Start the sync server and the Vite dev server together.

   ```bash
   npm run dev
   ```

   Or run them separately:

   ```bash
   npm run server   # WebSocket sync server on :8081
   npm start        # Vite dev server on :3000 (proxies /ws to :8081)
   ```

3. Open http://localhost:3000, share the room link in the top bar.

## Production

```bash
npm run build
PORT=8081 npm run server   # serves ./dist and the WebSocket endpoint
```

Rooms are persisted to `./data/rooms` (override with `ROOMS_DIR`). Empty rooms are dropped from memory after six hours but stay on disk. `GET /healthz` reports server status.

## GitHub Pages demo

`docs/` is served by GitHub Pages at <https://vikas-kukreti.github.io/react-canvas-draw/>. This static build saves diagrams and comments per room in this browser's `localStorage`. Choose **New board** to start fresh or reopen one of the three most recent boards. Bookmark a board's URL to return to it in the same browser. To move a diagram to another device, export and import JSON. Live invites require the sync server.

```bash
npm run build:pages   # VITE_STATIC_DEMO=1, base=/react-canvas-draw/, outputs to docs/
```

Commit the regenerated `docs/` folder and push to `main`; Pages picks it up automatically.

## Tests

```bash
npm test          # Vitest, single run
npm run test:watch
```

## Stack

React 19 · Vite 8 · Vitest 5 · `ws` (Node sync server). No UI/state libraries — the canvas and collaboration layer are dependency-free.

## Features

- Shapes: rectangle, service box, ellipse, decision diamond, database cylinder, text.
- Connectors: arrows and lines that glue to shapes, with border clipping, optional elbow routing, dashed styles, labels, both-end heads, and arrowheads.
- Pan, zoom, dot grid, multi-select, move, 8-way resize, alignment guides, optional grid snapping (`Alt` to bypass).
- Style the current selection (stroke, fill, width, connector options) from the toolbar or a floating selection popover (swatches + fill toggle); copy/paste/duplicate, nudging, z-order, per-user undo/redo.
- Share editable invite links or view-only links (`#r=<room>&view=1`) that allow pan/zoom/selection but block all edits.
- Real-time collaboration: live cursors with idle fade, remote selections, "editing" indicators, follow-a-teammate avatars, op sync, presence.
- Comment threads pinned to the canvas with replies and resolve/delete, plus emoji reactions.
- Templates and an empty-state picker (URL shortener, chat, rate limiter), a command palette (`Ctrl/Cmd+K`), keyboard-shortcut sheet (`?`), toasts, minimap, dark canvas.
- Touch: two-finger pinch zoom, space-to-pan, and a collapsible mobile toolbar.
- Durable rooms: debounced disk snapshots survive server restarts; edits made while offline are queued and replayed on reconnect.
- Export/import JSON (v2), PNG, and SVG (dark-mode aware); copy the diagram straight to the clipboard as a PNG. Legacy v1 exports are best-effort imported.
- Hardened sync server: schema-validated ops, object/comment limits, per-connection rate limiting, `/healthz`.

## Keyboard shortcuts

`V` select · `H` pan · `Space` pan · `P` pen · `R` rect · `S` service box · `O` ellipse · `D` diamond · `B` database · `A` arrow · `L` line · `T` text · `C` comment · `Del` delete · `Ctrl/Cmd+Z` undo · `Ctrl/Cmd+Shift+Z` redo · `Ctrl/Cmd+C/V` copy/paste · `Ctrl/Cmd+D` duplicate · `Ctrl/Cmd+A` select all · `Ctrl/Cmd+0` fit · `Ctrl/Cmd +/−` zoom · `Ctrl/Cmd+K` command palette · `?` shortcuts.

## Architecture

- `src/Canvas.jsx` — interaction, camera, object model application, collaboration wiring, comments, minimap.
- `src/diagram/objects.js` — shapes, arrows, hit-testing, drawing, import/export.
- `src/diagram/templates.js` — starter diagrams.
- `src/collab.js` — WebSocket client with offline queue.
- `server/roomState.js` — op validation and room state transitions.
- `server/index.js` — room state, op relay, cursor relay, persistence, static serving of `dist/`.
- `src/components.jsx` — toolbar and top bar.
- `src/CommandPalette.jsx`, `src/ErrorBoundary.jsx` — palette, shortcuts sheet, crash screen.
- `vite.config.mjs` — Vite build + dev WS proxy + Vitest config.
