import type { Connect, Plugin } from "vite";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { createReadStream, readFileSync, statSync } from "fs";
import { resolve, sep } from "path";

// The geodata release the tiles come from. It is part of every tile URL, so tiles
// can be cached for good and a new release is picked up at once.
function geodataVersion(): string {
  const lock = readFileSync(resolve(__dirname, "../data/geodata.lock"), "utf8");
  const version = lock.match(/^GEODATA_VERSION=(\S+)$/m)?.[1];
  if (!version) { throw new Error("data/geodata.lock has no GEODATA_VERSION"); }
  return version;
}

// Serves /tiles/<version>/... from data/tiles the way Caddy does in production
// (Caddyfile): gzipped tiles as they are on disk, 204 for a tile with nothing in it.
// Build the tiles with processing/build_geodata.py, or fetch the pinned release with
// scripts/restore_geodata.sh.
function serveTiles(): Plugin {
  const root = resolve(__dirname, "../data/tiles");
  const handler: Connect.NextHandleFunction = (req, res) => {
    const path = decodeURIComponent((req.url ?? "").split("?")[0]).replace(/^\/[^/]+\//, "");
    const file = resolve(root, path);
    const isTile = file.endsWith(".pbf");
    if (!file.startsWith(root + sep) || !statSync(file, { throwIfNoEntry: false })?.isFile()) {
      res.statusCode = isTile ? 204 : 404;
      res.end();
      return;
    }
    res.setHeader("Content-Type", isTile ? "application/vnd.mapbox-vector-tile" : "application/json");
    if (isTile) { res.setHeader("Content-Encoding", "gzip"); }
    createReadStream(file).pipe(res);
  };
  return {
    name: "serve-tiles",
    configureServer(server) { server.middlewares.use("/tiles", handler); },
    configurePreviewServer(server) { server.middlewares.use("/tiles", handler); },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), serveTiles()],
  define: {
    __GEODATA_VERSION__: JSON.stringify(geodataVersion()),
  },
  resolve: {
    alias: {
      "@": resolve(__dirname, "./src"),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/maplibre-gl/')) { return 'vendor-maplibre'; }
          if (id.includes('/node_modules/d3') || id.includes('/node_modules/d3-')) { return 'vendor-d3'; }
        },
      },
    },
  },
  test: {
    // The datasets read the theme, which reads the page.
    environment: "happy-dom",
    include: ["src/**/*.test.ts"],
  },
  server: {
    proxy: {
      // All /api/* requests go to the FastAPI backend at :3001.
      // Kolada proxying is handled there (avoids CORS — Kolada v3 has no CORS headers).
      "/api": "http://localhost:3001",
    },
  },
});
