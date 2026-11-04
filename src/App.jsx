import { useEffect, useRef, useState } from "react";
import { TOOLS } from "./constants";
import Canvas from "./Canvas";
import { Toolbar, TopBar, Icon } from "./components";
import "./App.css";

const colorForName = (name) => {
  const palette = ["#2f6fed", "#e5484d", "#29a383", "#f5a623", "#a78bfa", "#6b7280"];
  let h = 0;
  for (let i = 0; i < (name || "").length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return palette[h % palette.length];
};

const randomRoom = () =>
  Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 4);

const App = () => {
  const [tool, setTool] = useState(TOOLS.SELECT);
  const [settings, setSettings] = useState({ color: "#1f2328", sw: 2, fill: null });
  const [hist, setHist] = useState({ undo: false, redo: false });
  const [selCount, setSelCount] = useState(0);
  const [status, setStatus] = useState("connecting");
  const [zoom, setZoom] = useState(1);
  const [peers, setPeers] = useState([]);
  const [name, setName] = useState(() => localStorage.getItem("sdc:name") || "Guest");
  const [copied, setCopied] = useState(false);
  const [toolbarOpen, setToolbarOpen] = useState(() => {
    try {
      const saved = localStorage.getItem("sdc:toolbar");
      if (saved === "open" || saved === "closed") return saved === "open";
    } catch { /* noop */ }
    return window.innerWidth > 900;
  });
  const apiRef = useRef({});
  const fileInputRef = useRef(null);

  const setToolbar = (open) => {
    setToolbarOpen(open);
    try { localStorage.setItem("sdc:toolbar", open ? "open" : "closed"); } catch { /* noop */ }
  };

  const handleTool = (t) => {
    setTool(t);
    if (window.innerWidth <= 900) setToolbar(false);
  };

  const [room] = useState(() => {
    const m = window.location.hash.match(/r=([A-Za-z0-9_-]+)/);
    let r = m && m[1];
    if (!r) {
      r = randomRoom();
      window.history.replaceState(null, "", `#r=${r}`);
    }
    return r;
  });

  const profile = { name, color: colorForName(name) };

  const onNameChange = (v) => {
    setName(v);
    try { localStorage.setItem("sdc:name", v); } catch { /* noop */ }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      window.prompt("Copy this link:", window.location.href);
    }
  };

  const onImportClick = () => fileInputRef.current?.click();
  const onFileChange = (e) => {
    const f = e.target.files?.[0];
    if (f) apiRef.current.importFile?.(f);
    e.target.value = "";
  };

  return (
    <div className="app">
      <TopBar
        name={name}
        onNameChange={onNameChange}
        status={status}
        peers={peers}
        room={room}
        onCopyLink={handleCopyLink}
        copied={copied}
      />
      <div className="workbench">
        {toolbarOpen && (
          <div className="toolbar-backdrop" onClick={() => setToolbar(false)} aria-hidden="true" />
        )}
        {!toolbarOpen && (
          <button type="button" className="toolbar-fab" onClick={() => setToolbar(true)} title="Show tools">
            {Icon.menu()}
            <span>Tools</span>
          </button>
        )}
        <Toolbar
          tool={tool}
          onTool={handleTool}
          settings={settings}
          onSettings={setSettings}
          canUndo={hist.undo}
          canRedo={hist.redo}
          onUndo={() => apiRef.current.undo?.()}
          onRedo={() => apiRef.current.redo?.()}
          selectionCount={selCount}
          onDelete={() => apiRef.current.deleteSelected?.()}
          onClear={() => apiRef.current.clearAll?.()}
          onExportJSON={() => apiRef.current.exportJSON?.()}
          onExportPNG={() => apiRef.current.exportPNG?.()}
          onImportClick={onImportClick}
          zoom={zoom}
          onZoomIn={() => apiRef.current.zoomIn?.()}
          onZoomOut={() => apiRef.current.zoomOut?.()}
          onFit={() => apiRef.current.fit?.()}
          open={toolbarOpen}
          onClose={() => setToolbar(false)}
        />
        <div className="canvas-stage">
          <Canvas
            tool={tool}
            settings={settings}
            profile={profile}
            room={room}
            apiRef={apiRef}
            onTool={handleTool}
            onHistory={setHist}
            onSelect={setSelCount}
            onPeers={(list) => {
              const arr = Object.values(list || {});
              setPeers(arr.map((p) => ({ name: p.name, color: p.color })));
            }}
            onStatus={setStatus}
            onZoom={setZoom}
          />
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json"
          className="hidden"
          onChange={onFileChange}
        />
      </div>
    </div>
  );
};

export default App;
