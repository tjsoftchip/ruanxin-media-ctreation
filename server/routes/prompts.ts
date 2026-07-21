import type { Express, NextFunction } from "express";
import { readStoredSettings } from "../services/storage.js";
import { writeJsonFile } from "../services/fs.js";
import { mkdir } from "node:fs/promises";
import { dataDir, settingsFilePath } from "../services/storage.js";
import type { StoredPromptTemplate, StoredSettings } from "../types.js";

export function getCustomPrompt(category: string, promptId?: string): Promise<string | null> {
  return readStoredSettings().then((stored) => {
    const prompts = stored.prompts || [];
    if (promptId) {
      const found = prompts.find((p) => p.id === promptId && p.category === category);
      if (found) return found.content;
    }
    const found = prompts.find((p) => p.category === category);
    return found ? found.content : null;
  });
}

export function registerPromptsRoutes(app: Express): void {
  app.get("/api/prompts", async (_req, res, next) => {
    try {
      const stored = await readStoredSettings();
      res.json(stored.prompts || []);
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/prompts", async (req, res, next) => {
    try {
      const prompts = Array.isArray(req.body) ? req.body : [];
      const valid = prompts.filter((p) => {
        if (!p || typeof p !== "object") return false;
        return typeof p.id === "string" && typeof p.category === "string" && typeof p.name === "string" && typeof p.content === "string";
      });
      const stored = await readStoredSettings();
      const merged: StoredSettings = { ...stored, prompts: valid };
      await mkdir(dataDir, { recursive: true });
      await writeJsonFile(settingsFilePath, merged);
      res.json(valid);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/prompts/reset", async (_req, res, next) => {
    try {
      const stored = await readStoredSettings();
      const merged: StoredSettings = { ...stored, prompts: [] };
      await mkdir(dataDir, { recursive: true });
      await writeJsonFile(settingsFilePath, merged);
      res.json([]);
    } catch (error) {
      next(error);
    }
  });
}
