import { TOOLS, STROKE_PRESETS, STROKE_WIDTHS, FILL_PRESETS } from "./constants";

const I = ({ children, size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);

export const Icon = {
  select: () => <I><path d="M6 3l12 8-6 1-4 7-2-16z" /></I>,
  hand: () => <I><path d="M8 13V7a2 2 0 1 1 4 0v6M12 13V5a2 2 0 1 1 4 0v8M16 13V9a2 2 0 1 1 4 0v6a6 6 0 0 1-6 6H11l-4-4" /></I>,
  pen: () => <I><path d="M12 20h9M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4 12.5-12.5z" /></I>,
  rect: () => <I><rect x="3" y="4" width="18" height="16" rx="2" /></I>,
  rounded: () => <I><rect x="3" y="4" width="18" height="16" rx="6" /></I>,
  ellipse: () => <I><ellipse cx="12" cy="12" rx="9" ry="7" /></I>,
  diamond: () => <I><path d="M12 3l9 9-9 9-9-9 9-9z" /></I>,
  db: () => <I><ellipse cx="12" cy="5" rx="9" ry="3" /><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" /><path d="M3 12c0 1.66 4 3 9 3s9-1.34 9-3" /></I>,
  arrow: () => <I><path d="M5 12h14M13 6l6 6-6 6" /></I>,
  line: () => <I><path d="M5 19L19 5" /></I>,
  text: () => <I><path d="M4 7V4h16v3M12 4v16M8 20h8" /></I>,
  comment: () => <I><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></I>,
  undo: () => <I><path d="M3 7v6h6M3 13a9 9 0 1 0 3-7.7L3 13z" /></I>,
  redo: () => <I><path d="M21 7v6h-6M21 13a9 9 0 1 1-3-7.7L21 13z" /></I>,
  trash: () => <I><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></I>,
  zoomIn: () => <I><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3M11 8v6M8 11h6" /></I>,
  zoomOut: () => <I><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3M8 11h6" /></I>,
  fit: () => <I><path d="M3 3h6M3 3v6M21 3h-6M21 3v6M3 21h6M3 21v-6M21 21h-6M21 21v-6" /></I>,
  plus: () => <I><path d="M12 5v14M5 12h14" /></I>,
  image: () => <I><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="M21 15l-5-5L5 21" /></I>,
  svg: () => <I><path d="M16 18l6-6-6-6M8 6l-6 6 6 6" /></I>,
  upload: () => <I><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5-5 5 5M12 5v12" /></I>,
  download: () => <I><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 5v10" /></I>,
  share: () => <I><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="M8.6 10.7l6.8-4.4M8.6 13.3l6.8 4.4" /></I>,
  copy: () => <I><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></I>,
  check: () => <I><path d="M20 6L9 17l-5-5" /></I>,
  link: () => <I><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></I>,
  grid: () => <I><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18M3 15h18M9 3v18M15 3v18" /></I>,
  moon: () => <I><path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z" /></I>,
  sun: () => <I><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></I>,
  eye: () => <I><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" /><circle cx="12" cy="12" r="3" /></I>,
  menu: () => <I><path d="M4 6h16M4 12h16M4 18h16" /></I>,
  close: () => <I><path d="M6 6l12 12M18 6L6 18" /></I>,
};

export const TOOL_LABELS = {
  [TOOLS.SELECT]: "Select",
  [TOOLS.HAND]: "Pan",
  [TOOLS.PEN]: "Pen",
  [TOOLS.RECT]: "Rectangle",
  [TOOLS.ROUNDED]: "Service box",
  [TOOLS.ELLIPSE]: "Ellipse",
  [TOOLS.DIAMOND]: "Decision",
  [TOOLS.DB]: "Database",
  [TOOLS.ARROW]: "Arrow",
  [TOOLS.LINE]: "Line",
  [TOOLS.TEXT]: "Text",
  [TOOLS.COMMENT]: "Comment",
};

const shapeIcon = (type) => {
  switch (type) {
    case TOOLS.SELECT: return Icon.select();
    case TOOLS.HAND: return Icon.hand();
    case TOOLS.PEN: return Icon.pen();
    case TOOLS.RECT: return Icon.rect();
    case TOOLS.ROUNDED: return Icon.rounded();
    case TOOLS.ELLIPSE: return Icon.ellipse();
    case TOOLS.DIAMOND: return Icon.diamond();
    case TOOLS.DB: return Icon.db();
    case TOOLS.ARROW: return Icon.arrow();
    case TOOLS.LINE: return Icon.line();
    case TOOLS.TEXT: return Icon.text();
    case TOOLS.COMMENT: return Icon.comment();
    default: return null;
  }
};

export const Toolbar = ({
  tool,
  onTool,
  settings,
  onSettings,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  selectionCount,
  onDelete,
  onClear,
  onExportJSON,
  onExportPNG,
  onCopyPNG,
  onExportSVG,
  onImportClick,
  zoom,
  onZoomIn,
  onZoomOut,
  onFit,
  darkCanvas,
  onToggleDark,
  open = true,
  onClose,
}) => {
  const toolGroups = [
    { tools: [TOOLS.SELECT, TOOLS.HAND], label: "Navigate" },
    { tools: [TOOLS.RECT, TOOLS.ROUNDED, TOOLS.ELLIPSE, TOOLS.DIAMOND, TOOLS.DB], label: "Shapes" },
    { tools: [TOOLS.ARROW, TOOLS.LINE], label: "Connectors" },
    { tools: [TOOLS.PEN, TOOLS.TEXT], label: "Draw" },
    { tools: [TOOLS.COMMENT], label: "Collaborate" },
  ];

  return (
    <aside
      className={`toolbar ${open ? "open" : "closed"}`}
      aria-label="Toolbox"
      aria-hidden={!open}
      inert={!open}
    >
      <div className="toolbar-head">
        <span>Tools</span>
        <button type="button" className="tool-btn small" onClick={onClose} title="Hide tools">
          {Icon.close()}
        </button>
      </div>
      {toolGroups.map((g) => (
        <div className="toolbar-group" key={g.label}>
          <div className="toolbar-group-title">{g.label}</div>
          <div className="toolbar-group-body tools">
            {g.tools.map((t) => (
              <button
                key={t}
                type="button"
                className={`tool-btn ${tool === t ? "active" : ""}`}
                title={`${TOOL_LABELS[t]} (key: ${t === TOOLS.SELECT ? "V" : t === TOOLS.PEN ? "P" : t === TOOLS.RECT ? "R" : t === TOOLS.ROUNDED ? "S" : t === TOOLS.ELLIPSE ? "O" : t === TOOLS.DIAMOND ? "D" : t === TOOLS.DB ? "B" : t === TOOLS.ARROW ? "A" : t === TOOLS.LINE ? "L" : t === TOOLS.TEXT ? "T" : t === TOOLS.HAND ? "H" : t === TOOLS.COMMENT ? "C" : ""})`}
                onClick={() => onTool(t)}
              >
                {shapeIcon(t)}
              </button>
            ))}
          </div>
        </div>
      ))}

      <div className="toolbar-group">
        <div className="toolbar-group-title">Connector</div>
        <div className="toolbar-group-body row">
          <button
            type="button"
            className={`width-btn text-btn ${settings.route !== "elbow" ? "active" : ""}`}
            onClick={() => onSettings({ ...settings, route: "straight" })}
            title="Straight connectors"
          >
            Straight
          </button>
          <button
            type="button"
            className={`width-btn text-btn ${settings.route === "elbow" ? "active" : ""}`}
            onClick={() => onSettings({ ...settings, route: "elbow" })}
            title="Orthogonal connectors"
          >
            Elbow
          </button>
          <button
            type="button"
            className={`width-btn text-btn ${settings.dash ? "active" : ""}`}
            onClick={() => onSettings({ ...settings, dash: settings.dash ? "" : "6 4" })}
            title="Dashed connectors"
          >
            Dashed
          </button>
          <button
            type="button"
            className={`width-btn text-btn ${settings.bothEnds ? "active" : ""}`}
            onClick={() => onSettings({ ...settings, bothEnds: !settings.bothEnds })}
            title="Arrowheads on both ends"
          >
            Both ends
          </button>
        </div>
      </div>

      <div className="toolbar-group">
        <div className="toolbar-group-title">Stroke</div>
        <div className="toolbar-group-body">
          <div className="swatch-row">
            {STROKE_PRESETS.map((c) => (
              <button
                key={c}
                type="button"
                className={`swatch ${settings.color === c ? "active" : ""}`}
                style={{ backgroundColor: c }}
                title={c}
                onClick={() => onSettings({ ...settings, color: c })}
              />
            ))}
          </div>
          <label className="color-field">
            <input
              type="color"
              value={settings.color}
              onChange={(e) => onSettings({ ...settings, color: e.target.value })}
              title="Custom color"
            />
            <span>Custom</span>
          </label>
          <div className="width-row">
            {STROKE_WIDTHS.map((w) => (
              <button
                key={w}
                type="button"
                className={`width-btn ${settings.sw === w ? "active" : ""}`}
                onClick={() => onSettings({ ...settings, sw: w })}
                title={`Stroke width ${w}`}
              >
                <span style={{ width: 14, height: w, background: "currentColor", display: "inline-block", borderRadius: 2 }} />
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="toolbar-group">
        <div className="toolbar-group-title">Fill</div>
        <div className="toolbar-group-body">
          <div className="swatch-row">
            {FILL_PRESETS.map(({ value, label }) => (
              <button
                key={label}
                type="button"
                className={`swatch fill-swatch ${settings.fill === value ? "active" : ""} ${value === null ? "none" : ""}`}
                style={value ? { backgroundColor: value } : undefined}
                title={label}
                onClick={() => onSettings({ ...settings, fill: value })}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="toolbar-group">
        <div className="toolbar-group-title">History</div>
        <div className="toolbar-group-body row">
          <button type="button" className="tool-btn" disabled={!canUndo} onClick={onUndo} title="Undo (Ctrl+Z)">
            {Icon.undo()}
          </button>
          <button type="button" className="tool-btn" disabled={!canRedo} onClick={onRedo} title="Redo (Ctrl+Shift+Z)">
            {Icon.redo()}
          </button>
          <button
            type="button"
            className="tool-btn danger"
            disabled={selectionCount === 0}
            onClick={onDelete}
            title="Delete selected (Del)"
          >
            {Icon.trash()}
          </button>
          <button type="button" className="tool-btn danger" onClick={onClear} title="Clear diagram">
            <span style={{ display: "inline-flex", transform: "rotate(45deg)" }}>{Icon.plus()}</span>
          </button>
        </div>
      </div>

      <div className="toolbar-group">
        <div className="toolbar-group-title">View</div>
        <div className="toolbar-group-body row">
          <button
            type="button"
            className={`tool-btn ${settings.snap !== false ? "active" : ""}`}
            onClick={() => onSettings({ ...settings, snap: settings.snap === false })}
            title="Snap to grid (hold Alt to disable)"
          >
            {Icon.grid()}
          </button>
          <button
            type="button"
            className={`tool-btn ${darkCanvas ? "active" : ""}`}
            onClick={onToggleDark}
            title={darkCanvas ? "Light canvas" : "Dark canvas"}
          >
            {darkCanvas ? Icon.sun() : Icon.moon()}
          </button>
          <button type="button" className="tool-btn" onClick={onZoomIn} title="Zoom in">
            <Icon.zoomIn />
          </button>
          <button type="button" className="tool-btn" onClick={onZoomOut} title="Zoom out">
            <Icon.zoomOut />
          </button>
          <button type="button" className="tool-btn" onClick={onFit} title="Fit view">
            {Icon.fit()}
          </button>
          <span className="zoom-label">{Math.round(zoom * 100)}%</span>
        </div>
      </div>

      <div className="toolbar-group">
        <div className="toolbar-group-title">File</div>
        <div className="toolbar-group-body row">
          <button type="button" className="tool-btn" onClick={onExportJSON} title="Export JSON">
            {Icon.download()}
          </button>
          <button type="button" className="tool-btn" onClick={onExportPNG} title="Export PNG">
            {Icon.image()}
          </button>
          <button type="button" className="tool-btn" onClick={onCopyPNG} title="Copy image to clipboard">
            {Icon.copy()}
          </button>
          <button type="button" className="tool-btn" onClick={onExportSVG} title="Export SVG">
            {Icon.svg()}
          </button>
          <button type="button" className="tool-btn" onClick={onImportClick} title="Import JSON">
            {Icon.upload()}
          </button>
        </div>
      </div>

      <div className="toolbar-footer">
        <span className="kbd-hint">
          <kbd>V</kbd> select · <kbd>P</kbd> pen · <kbd>R</kbd> rect · <kbd>A</kbd> arrow · <kbd>T</kbd> text · <kbd>C</kbd> comment · <kbd>Space</kbd> pan
        </span>
      </div>
    </aside>
  );
};

export const TopBar = ({
  name,
  selfColor,
  onNameChange,
  status,
  peers,
  room,
  onCopyLink,
  onCopyViewLink,
  copied,
  onFollowPeer,
}) => {
  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="brand">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="3" width="18" height="18" rx="4" />
            <path d="M8 12h8M12 8v8" />
          </svg>
          <span>System Design Canvas</span>
        </div>
        <label className="name-field">
          <span className="name-label">You</span>
          <input
            type="text"
            value={name}
            onChange={(e) => onNameChange(e.target.value)}
            placeholder="Your name"
            maxLength={24}
          />
        </label>
      </div>

      <div className="topbar-center">
        <div className="room-pill">
          {Icon.link()}
          <span className="room-text">room / {room}</span>
          <button type="button" className="copy-btn" onClick={onCopyLink} title="Copy editable share link">
            {copied ? Icon.check() : Icon.copy()}
          </button>
          <button type="button" className="copy-btn" onClick={onCopyViewLink} title="Copy view-only link">
            {Icon.eye()}
          </button>
        </div>
      </div>

      <div className="topbar-right">
        <div className={`status-dot ${status}`} title={status} />
        <span className="status-text">{status}</span>
        <div className="avatars">
          <span className="avatar you" style={{ backgroundColor: selfColor }} title={`${name} (you)`}>
            {(name || "Y").slice(0, 1).toUpperCase()}
          </span>
          {peers.map((p) => (
            <button
              type="button"
              key={p.id}
              className="avatar"
              style={{ backgroundColor: p.color }}
              title={`Follow ${p.name || "guest"}`}
              onClick={() => onFollowPeer?.(p.id)}
            >
              {(p.name || "G").slice(0, 1).toUpperCase()}
            </button>
          ))}
        </div>
      </div>
    </header>
  );
};
