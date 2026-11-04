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

## Tests

```bash
npm test          # Vitest, single run
npm run test:watch
```

## Stack

React 19 · Vite 8 · Vitest 5 · `ws` (Node sync server). No UI/state libraries — the canvas and collaboration layer are dependency-free.

## Features

- Shapes: rectangle, service box, ellipse, decision diamond, database cylinder, text.
- Connectors: arrows and lines that glue to shapes.
- Pan, zoom, dot grid, multi-select, move, resize.
- Per-user undo/redo, delete, clear.
- Real-time collaboration: live cursors, op sync, presence.
- Export/import JSON (v2) and PNG. Legacy v1 exports are best-effort imported.

## Keyboard shortcuts

`V` select · `H` pan · `P` pen · `R` rect · `S` service box · `O` ellipse · `D` diamond · `B` database · `A` arrow · `L` line · `T` text · `Del` delete · `Ctrl/Cmd+Z` undo · `Ctrl/Cmd+Shift+Z` redo · `Ctrl/Cmd+0` fit · `Ctrl/Cmd +/−` zoom.

## Architecture

- `src/Canvas.jsx` — interaction, camera, object model application, collab wiring.
- `src/diagram/objects.js` — shapes, arrows, hit-testing, drawing, import/export.
- `src/collab.js` — WebSocket client.
- `server/index.js` — room state, op relay, cursor relay, static serving of `dist/`.
- `src/components.jsx` — toolbar and top bar.
- `vite.config.mjs` — Vite build + dev WS proxy + Vitest config.
