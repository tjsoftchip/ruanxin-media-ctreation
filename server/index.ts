import cors from "cors";
import dotenv from "dotenv";
import express, { type NextFunction, type Request, type Response } from "express";
import { mkdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import multer from "multer";
import { registerAllRoutes } from "./routes/index.js";
import { dataDir, settingsFilePath, migrateToNewStorage } from "./services/storage.js";
import { migrateInlineAudio } from "./services/audio.js";
import { formatBytes, maxAudioBytes } from "./util.js";

dotenv.config();

const app = express();
const port = Number(process.env.PORT || 3001);
const staticDir = process.env.MIMO_STATIC_DIR ? path.resolve(process.env.MIMO_STATIC_DIR) : "";

app.use(cors());
app.use(express.json({ limit: "80mb" }));

// ==== 挂载所有路由 ====
registerAllRoutes(app);

// ==== 静态文件服务 ====
if (staticDir) {
  app.use(express.static(staticDir));
  app.get(/^(?!\/api).*/, (_req: Request, res: Response) => {
    res.sendFile(path.join(staticDir, "index.html"));
  });
}

// ==== 全局错误处理器 ====
app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof multer.MulterError) {
    if (error.code === "LIMIT_FILE_SIZE") {
      res.status(413).json({
        error: `Reference audio is too large. Maximum file size is ${formatBytes(maxAudioBytes)}.`
      });
      return;
    }
    res.status(400).json({ error: error.message });
    return;
  }

  const message = error instanceof Error ? error.message : "Unexpected server error.";
  res.status(500).json({ error: message });
});

// ==== 服务启动 ====
export async function startServer(listenPort = port, host?: string) {
  await migrateInlineAudio().catch((err) => {
    console.error("[migration] Inline audio migration failed:", err instanceof Error ? err.message : err);
  });

  const server = host ? app.listen(listenPort, host) : app.listen(listenPort);

  server.once("listening", () => {
    const address = server.address();
    const resolvedPort = typeof address === "object" && address ? address.port : listenPort;
    const resolvedHost = host || "localhost";
    console.log(`MiMo voice clone proxy listening on http://${resolvedHost}:${resolvedPort}`);
  });

  return server;
}

export { app };

if (process.env.MIMO_NO_AUTO_LISTEN !== "1") {
  startServer(port, "::");
}
