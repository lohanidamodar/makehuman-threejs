import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "astro/config";
import node from "@astrojs/node";

const ROOT = process.cwd();

const MIME_BY_EXT = {
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".mhclo": "text/plain; charset=utf-8",
  ".mhmat": "text/plain; charset=utf-8",
  ".obj": "text/plain; charset=utf-8",
  ".mhtp": "application/octet-stream",
  ".mhsk": "application/octet-stream",
};

/**
 * Dev-only Vite middleware that serves /src, /demo, /data, and /vendor/three
 * straight from the repo root with zero file duplication during `npm run dev`.
 */
function serveWorkspaceAssetsPlugin() {
  return {
    name: "makehuman-serve-workspace-assets",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const cleanUrl = (req.url || "").split("?")[0];
        let target = null;

        if (cleanUrl.startsWith("/vendor/three/addons/")) {
          const rel = cleanUrl.slice("/vendor/three/addons/".length);
          target = path.join(ROOT, "node_modules", "three", "examples", "jsm", rel);
        } else if (cleanUrl.startsWith("/vendor/three/")) {
          const rel = cleanUrl.slice("/vendor/three/".length);
          target = path.join(ROOT, "node_modules", "three", "build", rel);
        } else if (
          cleanUrl.startsWith("/src/") ||
          cleanUrl.startsWith("/demo/") ||
          cleanUrl.startsWith("/data/")
        ) {
          target = path.join(ROOT, cleanUrl.slice(1));
        }

        if (!target) return next();
        const resolved = path.resolve(target);
        if (!resolved.startsWith(ROOT) || !fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
          return next();
        }
        const ext = path.extname(resolved).toLowerCase();
        res.setHeader("Content-Type", MIME_BY_EXT[ext] || "application/octet-stream");
        fs.createReadStream(resolved).pipe(res);
      });
    },
  };
}

export default defineConfig({
  srcDir: "./site",
  publicDir: "./public",
  output: "server",
  adapter: node({
    mode: "standalone",
  }),
  security: {
    // Allow cross-origin Streamable HTTP JSON-RPC POST requests to /mcp from AI agents & MCP clients
    checkOrigin: false,
  },
  vite: {
    plugins: [serveWorkspaceAssetsPlugin()],
    ssr: {
      // Keep three & node built-ins externalized cleanly on server
      external: ["three"],
    },
  },
});
