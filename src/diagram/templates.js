import { mkObject } from "./objects";

const box = (id, type, x, y, w, h, text, fill = null, stroke = "#1f2328") => ({
  ...mkObject(type, { stroke, fill }),
  id,
  x,
  y,
  w,
  h,
  text,
  fs: 14,
});

const arrow = (id, from, to, label = "") => ({
  ...mkObject("arrow", {
    from: { id: from, fx: 0.5, fy: 0.5 },
    to: { id: to, fx: 0.5, fy: 0.5 },
    head: 1,
    route: "elbow",
  }),
  id,
  label,
});

const templates = [
  {
    id: "url-shortener",
    name: "URL shortener",
    description: "Client, gateway, write path, cache and analytics.",
    build: () => [
      box("u1", "ellipse", 40, 110, 110, 60, "Client", "#dbeafe"),
      box("u2", "rounded", 220, 110, 160, 60, "API Gateway", "#dbeafe"),
      box("u3", "rounded", 450, 110, 160, 60, "Shortener", "#dcf5e6"),
      box("u4", "db", 700, 30, 140, 90, "Postgres", "#fff3d6"),
      box("u5", "rounded", 700, 190, 140, 70, "Redis cache", "#ece7fb"),
      box("u6", "rounded", 450, 240, 160, 60, "Event queue", "#fde3e3"),
      box("u7", "rounded", 700, 320, 150, 60, "Analytics", "#fde3e3"),
      arrow("a1", "u1", "u2", "HTTPS"),
      arrow("a2", "u2", "u3", "route"),
      arrow("a3", "u3", "u4", "write"),
      arrow("a4", "u3", "u5", "cache"),
      arrow("a5", "u3", "u6", "click"),
      arrow("a6", "u6", "u7", "consume"),
    ],
  },
  {
    id: "chat",
    name: "Chat system",
    description: "WebSocket gateway, message store and fan-out.",
    build: () => [
      box("c1", "ellipse", 30, 90, 110, 60, "Clients", "#dbeafe"),
      box("c2", "rounded", 200, 90, 170, 60, "WS gateway", "#dbeafe"),
      box("c3", "rounded", 430, 90, 160, 60, "Chat service", "#dcf5e6"),
      box("c4", "db", 670, 30, 150, 90, "Messages", "#fff3d6"),
      box("c5", "rounded", 670, 170, 150, 70, "Presence (Redis)", "#ece7fb"),
      box("c6", "rounded", 430, 250, 160, 60, "Pub/Sub", "#fde3e3"),
      box("c7", "ellipse", 670, 300, 150, 60, "Other clients", "#dbeafe"),
      arrow("c8", "c1", "c2", "WSS"),
      arrow("c9", "c2", "c3", "send"),
      arrow("c10", "c3", "c4", "persist"),
      arrow("c11", "c3", "c5", "heartbeat"),
      arrow("c12", "c3", "c6", "publish"),
      arrow("c13", "c6", "c7", "fan-out"),
    ],
  },
  {
    id: "rate-limiter",
    name: "Rate limiter",
    description: "Token bucket behind an API gateway.",
    build: () => [
      box("r1", "ellipse", 40, 110, 110, 60, "Client", "#dbeafe"),
      box("r2", "rounded", 220, 110, 160, 60, "API Gateway", "#dbeafe"),
      box("r3", "diamond", 440, 90, 160, 100, "Allowed?", "#fff3d6"),
      box("r4", "rounded", 680, 30, 150, 70, "Rate limiter", "#ece7fb"),
      box("r5", "db", 680, 180, 150, 90, "Redis counters", "#fde3e3"),
      box("r6", "rounded", 680, 320, 150, 60, "Upstream", "#dcf5e6"),
      box("r7", "rounded", 440, 280, 160, 60, "429 response", "#fde3e3"),
      arrow("r8", "r1", "r2", "request"),
      arrow("r9", "r2", "r3", "check"),
      arrow("r10", "r3", "r4", "yes"),
      arrow("r11", "r4", "r5", "incr"),
      arrow("r12", "r4", "r6", "allow"),
      arrow("r13", "r3", "r7", "no"),
    ],
  },
];

export const TEMPLATES = templates;

export const buildTemplate = (id) => {
  const template = templates.find((t) => t.id === id);
  return template ? template.build() : [];
};
