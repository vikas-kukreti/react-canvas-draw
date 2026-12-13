import { useEffect, useMemo, useRef, useState } from "react";

export const CommandPalette = ({ open, onClose, actions }) => {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setIndex(0);
    const timer = setTimeout(() => inputRef.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter((a) =>
      `${a.label} ${a.hint || ""} ${a.group || ""}`.toLowerCase().includes(q)
    );
  }, [actions, query]);

  useEffect(() => setIndex(0), [query]);

  if (!open) return null;

  const run = (action) => {
    if (!action) return;
    onClose();
    action.run();
  };

  const onKeyDown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setIndex((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      run(filtered[index]);
    }
  };

  return (
    <div className="modal-backdrop" onPointerDown={onClose}>
      <div
        className="palette"
        role="dialog"
        aria-label="Command palette"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          className="palette-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Search actions, tools and templates…"
          spellCheck={false}
        />
        <div className="palette-list">
          {filtered.length === 0 && <div className="palette-empty">No matching actions.</div>}
          {filtered.map((a, i) => (
            <button
              type="button"
              key={a.id}
              className={`palette-item ${i === index ? "active" : ""}`}
              onMouseEnter={() => setIndex(i)}
              onClick={() => run(a)}
            >
              <span className="palette-label">{a.label}</span>
              <span className="palette-hint">{a.hint || a.group || ""}</span>
            </button>
          ))}
        </div>
        <div className="palette-foot">↑↓ navigate · ↵ run · esc close</div>
      </div>
    </div>
  );
};

const SHORTCUT_GROUPS = [
  {
    title: "Tools",
    items: [
      ["V", "Select"],
      ["H / Space", "Pan"],
      ["P", "Pen"],
      ["R / S", "Rectangle / service box"],
      ["O / D / B", "Ellipse / decision / database"],
      ["A / L", "Arrow / line"],
      ["T / C", "Text / comment"],
    ],
  },
  {
    title: "Edit",
    items: [
      ["Del", "Delete selection"],
      ["Ctrl/Cmd + Z", "Undo"],
      ["Ctrl/Cmd + Shift + Z", "Redo"],
      ["Ctrl/Cmd + C / V", "Copy / paste"],
      ["Ctrl/Cmd + D", "Duplicate"],
      ["Ctrl/Cmd + A", "Select all"],
      ["Arrow keys", "Nudge (Shift = 10px)"],
      ["[ / ]", "Send to back / bring to front"],
    ],
  },
  {
    title: "View & navigation",
    items: [
      ["Ctrl/Cmd + 0", "Fit diagram"],
      ["Ctrl/Cmd + + / −", "Zoom"],
      ["Scroll / pinch", "Pan or zoom"],
      ["Shift + drag", "Lock to one axis"],
      ["Alt + drag", "Disable snapping"],
    ],
  },
  {
    title: "Collaboration",
    items: [
      ["Ctrl/Cmd + K", "Command palette"],
      ["?", "This shortcut sheet"],
      ["Click avatar", "Jump to a teammate"],
      ["Double-click", "Edit label"],
    ],
  },
];

export const ShortcutsDialog = ({ open, onClose }) => {
  if (!open) return null;
  return (
    <div className="modal-backdrop" onPointerDown={onClose}>
      <div
        className="shortcuts-modal"
        role="dialog"
        aria-label="Keyboard shortcuts"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <header className="modal-head">
          <span>Keyboard shortcuts</span>
          <button type="button" className="modal-close" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="shortcuts-grid">
          {SHORTCUT_GROUPS.map((group) => (
            <section key={group.title}>
              <h3>{group.title}</h3>
              {group.items.map(([keys, label]) => (
                <div className="shortcut-row" key={keys + label}>
                  <kbd>{keys}</kbd>
                  <span>{label}</span>
                </div>
              ))}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
};
