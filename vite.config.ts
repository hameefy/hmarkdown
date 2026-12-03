import { defineConfig } from "vite";

// Tauri expects a fixed dev port and a relative build.
export default defineConfig({
  clearScreen: false,
  base: "./",
  server: { port: 1420, strictPort: true, host: "127.0.0.1" },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 4000,
    sourcemap: false,
  },
});
