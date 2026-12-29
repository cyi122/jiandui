import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

const host = process.env.TAURI_DEV_HOST;

// Single source of truth for the app version shown in the UI: package.json,
// which is bumped in sync with tauri.conf.json / Cargo.toml every release.
// Injected at build time so the frontend can never carry a stale hardcoded
// version (0.3.2 shipped with APP_VERSION still "0.3.0", causing a false
// "new version 0.3.1 (current 0.3.0)" prompt on startup).
const pkg = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf-8"),
) as { version: string };

export default defineConfig({
  clearScreen: false,
  build: {
    // Android minSdk is 24 and old devices (e.g. Mi 6X, Android 9) ship
    // WebView Chrome 74, which cannot parse ?? / ?. (Chrome 80+) — the
    // whole module failed to parse and the app opened to a white screen.
    // Transpile syntax down to chrome74; runtime APIs newer than that
    // must be avoided/polyfilled in src.
    target: "chrome74",
    cssTarget: "chrome74",
  },
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
});
