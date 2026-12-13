export const TOOLS = {
  SELECT: "select",
  HAND: "hand",
  PEN: "pen",
  RECT: "rect",
  ROUNDED: "rounded",
  ELLIPSE: "ellipse",
  DIAMOND: "diamond",
  DB: "db",
  ARROW: "arrow",
  LINE: "line",
  TEXT: "text",
  COMMENT: "comment",
};

export const SHAPES = [
  { type: "rect", label: "Rectangle", key: "R" },
  { type: "rounded", label: "Service box", key: "S" },
  { type: "ellipse", label: "Ellipse", key: "O" },
  { type: "diamond", label: "Decision", key: "D" },
  { type: "db", label: "Database", key: "B" },
];

export const STROKE_PRESETS = [
  "#1f2328",
  "#2f6fed",
  "#e5484d",
  "#29a383",
  "#f5a623",
  "#a78bfa",
  "#6b7280",
  "#f5f6f8",
];

export const FILL_PRESETS = [
  { value: null, label: "None" },
  { value: "#ffffff", label: "White" },
  { value: "#dbeafe", label: "Blue" },
  { value: "#dcf5e6", label: "Green" },
  { value: "#fde3e3", label: "Red" },
  { value: "#fff3d6", label: "Amber" },
  { value: "#ece7fb", label: "Purple" },
];

export const STROKE_WIDTHS = [2, 3, 5, 8];

export const ZOOM_MIN = 0.25;
export const ZOOM_MAX = 4;
export const ZOOM_STEP = 0.2;
export const MIN_SIZE = 8;
export const GRID_STEP = 28;
export const HIT_TOLERANCE = 8;
export const UNDO_LIMIT = 80;
