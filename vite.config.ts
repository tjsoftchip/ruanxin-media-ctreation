import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    host: "::",
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:3001",
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on("error", (err, _req, res) => {
            if ((err as NodeJS.ErrnoException).code === "ECONNREFUSED") {
              if ("headersSent" in res && !res.headersSent) {
                res.writeHead(503, { "Content-Type": "application/json" });
              }
              res.end(JSON.stringify({ error: "Server is starting up, please retry..." }));
            }
          });
        }
      }
    }
  }
});
