import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const local = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig(({ mode }) => {
  // `vite build --mode demo`: a static build for GitHub Pages. The tournament engine from
  // backend/src runs in the page (src/demo/local-server.ts), so there is no server to host.
  const demo = mode === "demo";
  return {
    plugins: [react()],
    base: demo ? (process.env.DEMO_BASE ?? "./") : "/",
    define: demo
      ? {
          "import.meta.env.VITE_DEMO": JSON.stringify("1")
        }
      : {},
    resolve: {
      alias: demo
        ? [
            { find: /^node:(fs|path|crypto)$/, replacement: local("./src/demo/node-shims.ts") },
            { find: /^(\.\.?\/)+(lib\/)?transport$/, replacement: local("./src/demo/transport.ts") }
          ]
        : []
    },
    server: {
      port: 5173,
      host: true,
      proxy: {
        "/socket.io": { target: "http://localhost:4000", ws: true },
        "/api": { target: "http://localhost:4000" },
        "/health": { target: "http://localhost:4000" }
      }
    }
  };
});
