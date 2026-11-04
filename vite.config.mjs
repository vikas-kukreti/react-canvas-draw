import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    allowedHosts: ["dry-magnificent-enrollment-forestry.trycloudflare.com"],
    proxy: {
      // Same-origin WebSocket in dev; the sync server runs on :8081.
      "/ws": {
        target: "http://localhost:8081",
        ws: true,
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: "dist",
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: "./src/testSetup.js",
    css: false,
  },
});
