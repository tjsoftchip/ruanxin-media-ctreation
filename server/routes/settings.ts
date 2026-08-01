import type { Express, NextFunction } from "express";
import { readApiSettings, readStoredSettings, writeApiSettings, writeLlmSettings } from "../services/storage.js";
import { writeJsonFile } from "../services/fs.js";
import { mkdir } from "node:fs/promises";
import { dataDir, settingsFilePath, DEFAULT_LLM_BASE_URL, DEFAULT_LLM_MODEL } from "../services/storage.js";
import { getDefaultTtsProviderSettings } from "../providers/index.js";
import type { ApiSettings, LlmSettings, StoredSettings } from "../types.js";
import { mimoEndpoint, maxAudioBytes, allowedMimeTypes } from "../util.js";

export function registerSettingsRoutes(app: Express): void {
  app.get("/api/status", (_req, res) => {
    res.json({
      ok: true,
      model: "mimo-v2.5-tts-voiceclone",
      apiKeyConfigured: Boolean(process.env.MIMO_API_KEY),
      hasEnvKey: Boolean(process.env.MIMO_API_KEY),
      maxAudioBytes,
      allowedMimeTypes: Array.from(allowedMimeTypes)
    });
  });

  app.get("/api/settings", async (_req, res, next) => {
    try {
      const settings = await readApiSettings();
      const stored = await readStoredSettings();
      res.json({
        apiKey: settings.apiKey ?? process.env.MIMO_API_KEY ?? "",
        apiEndpoint: settings.apiEndpoint ?? mimoEndpoint,
        configured: Boolean(settings.apiKey || process.env.MIMO_API_KEY),
        llm: stored.llm,
        ttsProvider: stored.ttsProvider || getDefaultTtsProviderSettings()
      });
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/settings", async (req, res, next) => {
    try {
      const body = req.body as ApiSettings;
      const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
      const apiEndpoint = typeof body.apiEndpoint === "string" ? body.apiEndpoint.trim() : "";

      if (!apiKey) {
        res.status(400).json({ error: "API Key is required." });
        return;
      }

      const settings: ApiSettings = {
        apiKey,
        apiEndpoint: apiEndpoint || mimoEndpoint
      };

      await writeApiSettings(settings);
      const stored = await readStoredSettings();
      res.json({
        apiKey: settings.apiKey,
        apiEndpoint: settings.apiEndpoint,
        configured: true,
        llm: stored.llm
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/llm/settings", async (_req, res, next) => {
    try {
      const stored = await readStoredSettings();
      res.json(stored.llm);
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/llm/settings", async (req, res, next) => {
    try {
      const body = req.body as LlmSettings;
      const baseUrl = typeof body.baseUrl === "string" && body.baseUrl.trim() ? body.baseUrl.trim() : DEFAULT_LLM_BASE_URL;
      const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
      const modelName = typeof body.modelName === "string" && body.modelName.trim() ? body.modelName.trim() : DEFAULT_LLM_MODEL;

      const llm: LlmSettings = { baseUrl, apiKey, modelName };
      await writeLlmSettings(llm);
      res.json(llm);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/tts/settings", async (_req, res, next) => {
    try {
      const stored = await readStoredSettings();
      res.json(stored.ttsProvider || getDefaultTtsProviderSettings());
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/tts/settings", async (req, res, next) => {
    try {
      const body = req.body as Record<string, unknown>;
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (!name) {
        res.status(400).json({ error: "TTS 提供商名称不能为空" });
        return;
      }

      const ttsProvider = {
        name,
        baseUrl: typeof body.baseUrl === "string" ? body.baseUrl.trim() : undefined,
        model: typeof body.model === "string" ? body.model.trim() : undefined,
        apiKey: typeof body.apiKey === "string" ? body.apiKey.trim() : undefined,
      };

      const existing = await readStoredSettings();
      const merged: StoredSettings = { ...existing, ttsProvider };
      await mkdir(dataDir, { recursive: true });
      await writeJsonFile(settingsFilePath, merged);
      res.json(ttsProvider);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/comfyui/settings", async (_req, res, next) => {
    try {
      const stored = await readStoredSettings();
      res.json(stored.comfyui ?? { url: "http://127.0.0.1:8188" });
    } catch (error) { next(error); }
  });

  app.put("/api/comfyui/settings", async (req, res, next) => {
    try {
      const stored = await readStoredSettings();
      const raw = typeof req.body?.url === "string" ? req.body.url.trim() : "";
      let url = "";
      if (raw) {
        try {
          const parsed = new URL(raw);
          if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("invalid protocol");
          url = parsed.toString().replace(/\/+$/, "");
        } catch {
          res.status(400).json({ error: "无效的 ComfyUI 地址，需为 http:// 或 https:// 开头的完整 URL" });
          return;
        }
      }
      if (!url) url = "http://127.0.0.1:8188";
      const merged: StoredSettings = { ...stored, comfyui: { url } };
      await mkdir(dataDir, { recursive: true });
      await writeJsonFile(settingsFilePath, merged);
      res.json({ url });
    } catch (error) { next(error); }
  });
}
