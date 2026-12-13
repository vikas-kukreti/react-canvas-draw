import { useEffect, useRef, useState } from "react";
import { TOOLS } from "./constants";
import Canvas from "./Canvas";
import { Toolbar, TopBar, Icon, TOOL_LABELS } from "./components";
import { CommandPalette, ShortcutsDialog } from "./CommandPalette";
import { TEMPLATES } from "./diagram/templates";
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
  const [settings, setSettings] = useState({
    color: "#1f2328",
    sw: 2,
    fill: null,
    snap: true,
    route: "elbow",
    dash: "",
    bothEnds: false,
  });
  const [hist, setHist] = useState({ undo: false, redo: false });
  const [selCount, setSelCount] = useState(0);
  const [status, setStatus] = useState("connecting");
  const [zoom, setZoom] = useState(1);
  const [peers, setPeers] = useState([]);
  const [name, setName] = useState(() => localStorage.getItem("sdc:name") || "Guest");
  const [copied, setCopied] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [darkCanvas, setDarkCanvas] = useState(() => {
    try {
      return localStorage.getItem("sdc:dark") === "1";
    } catch {
      return false;
    }
  });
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

  const updateSettings = (next, opts = {}) => {
    const styleChanged =
      next.color !== settings.color ||
      next.sw !== settings.sw ||
      next.fill !== settings.fill ||
      next.fs !== settings.fs ||
      next.route !== settings.route ||
      next.dash !== settings.dash ||
      next.bothEnds !== settings.bothEnds;
    setSettings(next);
    // `sync` updates come from the selection toolbar after it already applied
    // the style; re-applying here would recurse through onSettings.
    if (styleChanged && !opts.sync) apiRef.current.applyStyle?.(next);
  };

  const toggleDark = () =>
    setDarkCanvas((v) => {
      const next = !v;
      try {
        localStorage.setItem("sdc:dark", next ? "1" : "0");
      } catch {
        /* noop */
      }
      return next;
    });

  const [room] = useState(() => {
    const m = window.location.hash.match(/r=([A-Za-z0-9_-]+)/);
    let r = m && m[1];
    if (!r) {
      r = randomRoom();
      const view = /(?:^|[#&?])view=1(?:&|$)/.test(window.location.hash) ? "&view=1" : "";
      window.history.replaceState(null, "", `#r=${r}${view}`);
    }
    return r;
  });

  const [viewOnly] = useState(() => /(?:^|[#&?])view=1(?:&|$)/.test(window.location.hash));
  useEffect(() => {
    const changeBoard = () => window.location.reload();
    window.addEventListener("hashchange", changeBoard);
    return () => window.removeEventListener("hashchange", changeBoard);
  }, []);

  // Debounce the identity used for the collaboration socket so a typo in the
  // name field doesn't reconnect the websocket on every keystroke.
  const [presenceName, setPresenceName] = useState(name);
  useEffect(() => {
    const t = setTimeout(() => setPresenceName(name), 450);
    return () => clearTimeout(t);
  }, [name]);
  const profile = { name: presenceName, color: colorForName(presenceName) };

  const onNameChange = (v) => {
    setName(v);
    try { localStorage.setItem("sdc:name", v); } catch { /* noop */ }
  };

  const dismissToast = (id) => setToasts((prev) => prev.filter((t) => t.id !== id));

  const toast = ({ message, action = null, duration = 3200 }) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, action }]);
    if (duration) setTimeout(() => dismissToast(id), duration);
  };

  const copyText = async (text) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      /* fall through to the legacy path */
    }
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  };

  const handleCopyLink = async () => {
    const ok = await copyText(window.location.href);
    if (ok) {
      setCopied(true);
      toast({ message: "Invite link copied to clipboard" });
      setTimeout(() => setCopied(false), 1400);
    } else {
      toast({ message: "Couldn't access the clipboard — copy the URL from the address bar." });
    }
  };

  const handleCopyViewLink = async () => {
    const u = new URL(window.location.href);
    const hash = u.hash.replace(/^#/, "").replace(/(?:^|&)view=1/g, "");
    u.hash = hash ? `${hash}&view=1` : "view=1";
    const ok = await copyText(u.toString());
    toast({
      message: ok
        ? "View-only link copied — collaborators can watch but not edit."
        : "Couldn't access the clipboard — copy the URL from the address bar.",
    });
  };

  const onImportClick = () => fileInputRef.current?.click();
  const onFileChange = (e) => {
    const f = e.target.files?.[0];
    if (f) apiRef.current.importFile?.(f);
    e.target.value = "";
  };

  useEffect(() => {
    const onKey = (e) => {
      const tag = (e.target?.tagName || "").toLowerCase();
      const typing = tag === "input" || tag === "textarea";
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      if (e.key === "?" && !typing && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }
      if (e.key === "Escape") {
        setPaletteOpen(false);
        setShortcutsOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const paletteActions = [
    ...Object.entries(TOOL_LABELS).map(([id, label]) => ({
      id: `tool-${id}`,
      label: `Tool: ${label}`,
      group: "Tools",
      run: () => handleTool(id),
    })),
    { id: "undo", label: "Undo", hint: "Ctrl/Cmd+Z", group: "Edit", run: () => apiRef.current.undo?.() },
    { id: "redo", label: "Redo", hint: "Ctrl/Cmd+Shift+Z", group: "Edit", run: () => apiRef.current.redo?.() },
    { id: "duplicate", label: "Duplicate selection", hint: "Ctrl/Cmd+D", group: "Edit", run: () => apiRef.current.duplicate?.() },
    { id: "delete", label: "Delete selection", hint: "Del", group: "Edit", run: () => apiRef.current.deleteSelected?.() },
    { id: "fit", label: "Fit diagram to view", hint: "Ctrl/Cmd+0", group: "View", run: () => apiRef.current.fit?.() },
    { id: "zoom-in", label: "Zoom in", group: "View", run: () => apiRef.current.zoomIn?.() },
    { id: "zoom-out", label: "Zoom out", group: "View", run: () => apiRef.current.zoomOut?.() },
    {
      id: "snap",
      label: `Snap to grid: ${settings.snap !== false ? "on" : "off"}`,
      group: "View",
      run: () => updateSettings({ ...settings, snap: settings.snap === false }),
    },
    {
      id: "dark",
      label: `Canvas theme: ${darkCanvas ? "dark" : "light"}`,
      group: "View",
      run: toggleDark,
    },
    { id: "export-json", label: "Export JSON", group: "File", run: () => apiRef.current.exportJSON?.() },
    { id: "export-png", label: "Export PNG", group: "File", run: () => apiRef.current.exportPNG?.() },
    { id: "copy-png", label: "Copy Image to Clipboard", group: "File", run: () => apiRef.current.copyPNG?.() },
    { id: "export-svg", label: "Export SVG", group: "File", run: () => apiRef.current.exportSVG?.() },
    { id: "import", label: "Import JSON", group: "File", run: onImportClick },
    { id: "copy-link", label: "Copy invite link (editable)", group: "Share", run: handleCopyLink },
    { id: "copy-view-link", label: "Copy view-only link", group: "Share", run: handleCopyViewLink },
    { id: "shortcuts", label: "Show keyboard shortcuts", hint: "?", group: "Help", run: () => setShortcutsOpen(true) },
    { id: "clear", label: "Clear canvas", group: "Danger", run: () => apiRef.current.clearAll?.() },
    ...TEMPLATES.map((t) => ({
      id: `template-${t.id}`,
      label: `Template: ${t.name}`,
      hint: t.description,
      group: "Templates",
      run: () => apiRef.current.loadTemplate?.(t.id),
    })),
  ];

  return (
    <div className={darkCanvas ? "app dark" : "app"}>
      <TopBar
        onCommands={() => setPaletteOpen(true)}
        viewOnly={viewOnly}
        name={name}
        selfColor={profile.color}
        onNameChange={onNameChange}
        status={status}
        peers={peers}
        room={room}
        onCopyLink={handleCopyLink}
        onCopyViewLink={handleCopyViewLink}
        copied={copied}
        onFollowPeer={(id) => apiRef.current.focusPeer?.(id)}
      />
      <div className="workbench">
        {viewOnly && (
          <div className="view-badge" title="This link is view-only. Edits are disabled.">
            {Icon.eye()} View only
          </div>
        )}
        {!viewOnly && toolbarOpen && (
          <div className="toolbar-backdrop" onClick={() => setToolbar(false)} aria-hidden="true" />
        )}
        {!viewOnly && !toolbarOpen && (
          <button type="button" className="toolbar-fab" onClick={() => setToolbar(true)} title="Show tools">
            {Icon.menu()}
            <span>Tools</span>
          </button>
        )}
        {!viewOnly && <Toolbar
          tool={tool}
          onTool={handleTool}
          settings={settings}
          onSettings={updateSettings}
          canUndo={hist.undo}
          canRedo={hist.redo}
          onUndo={() => apiRef.current.undo?.()}
          onRedo={() => apiRef.current.redo?.()}
          selectionCount={selCount}
          onDelete={() => apiRef.current.deleteSelected?.()}
          onClear={() => apiRef.current.clearAll?.()}
          onExportJSON={() => apiRef.current.exportJSON?.()}
          onExportPNG={() => apiRef.current.exportPNG?.()}
          onCopyPNG={() => apiRef.current.copyPNG?.()}
          onExportSVG={() => apiRef.current.exportSVG?.()}
          onImportClick={onImportClick}
          darkCanvas={darkCanvas}
          onToggleDark={toggleDark}
          open={toolbarOpen}
          onClose={() => setToolbar(false)}
        />}
        <div className="canvas-stage">
          <Canvas
            tool={tool}
            settings={settings}
            profile={profile}
            room={room}
            apiRef={apiRef}
            darkCanvas={darkCanvas}
            onImport={onImportClick}
            onToast={toast}
            onTool={handleTool}
            onHistory={setHist}
            onSelect={setSelCount}
            onPeers={(list) => {
              const entries = list && typeof list === "object" && !Array.isArray(list)
                ? Object.entries(list)
                : (list || []).map((p) => [p.id, p]);
              setPeers(entries.map(([id, p]) => ({ id, name: p.name, color: p.color })));
            }}
            onStatus={setStatus}
            onZoom={setZoom}
            onSettings={updateSettings}
            toolbarOpen={toolbarOpen && !viewOnly}
            readOnly={viewOnly}
          />
        </div>
        <div className="zoom-dock" role="group" aria-label="Canvas view">
          <button className="tool-btn" title="Zoom out" onClick={() => apiRef.current.zoomOut?.()}>−</button>
          <span>{Math.round(zoom * 100)}%</span>
          <button className="tool-btn" title="Zoom in" onClick={() => apiRef.current.zoomIn?.()}>{Icon.plus()}</button>
          <button className="tool-btn" title="Fit view" onClick={() => apiRef.current.fit?.()}>{Icon.fit()}</button>
          <button className="tool-btn" title="Keyboard shortcuts" onClick={() => setShortcutsOpen(true)}>?</button>
        </div>
        {peers.length > 0 && !viewOnly && <div className="reaction-bar" role="group" aria-label="Send a reaction">
          {["👍", "🎉", "❤️", "🔥"].map((emoji) => (
            <button
              key={emoji}
              type="button"
              className="reaction-btn"
              title={`React ${emoji}`}
              onClick={() => apiRef.current.react?.(emoji)}
            >
              {emoji}
            </button>
          ))}
        </div>}
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json"
          className="hidden"
          onChange={onFileChange}
        />
      </div>
      <div className="toast-stack" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div className="toast" key={t.id}>
            <span>{t.message}</span>
            {t.action && (
              <button
                type="button"
                onClick={() => {
                  t.action.onClick();
                  dismissToast(t.id);
                }}
              >
                {t.action.label}
              </button>
            )}
            <button type="button" className="toast-close" onClick={() => dismissToast(t.id)} aria-label="Dismiss">
              {Icon.close()}
            </button>
          </div>
        ))}
      </div>
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        actions={(viewOnly
          ? paletteActions.filter(
              (a) =>
                !["Edit", "Tools", "Danger", "Templates"].includes(a.group) &&
                a.id !== "import" &&
                a.id !== "copy-link"
            )
          : paletteActions).filter(a => import.meta.env.VITE_STATIC_DEMO !== "1" || a.group !== "Share")}
      />
      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
};

export default App;
