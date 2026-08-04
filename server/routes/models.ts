import type { Express, NextFunction } from "express";
import { fetchWithProxy } from "../proxy.js";
import { readStoredSettings } from "../services/storage.js";
import { getLlmConfig } from "../services/llm.js";

export function registerModelsRoutes(app: Express): void {
  app.post("/api/models", async (req, res, next) => {
    try {
      const stored = await readStoredSettings();
      const headerKey = req.headers["x-api-key"];
      const globalKey = (typeof headerKey === "string" && headerKey.trim()) ? headerKey.trim() : stored.apiKey || process.env.MIMO_API_KEY || "";
      const baseUrl = (typeof req.body?.baseUrl === "string" && req.body.baseUrl.trim()) ? req.body.baseUrl.trim().replace(/\/+$/, "") : stored.llm.baseUrl.replace(/\/+$/, "");
      const apiKey = (typeof req.body?.apiKey === "string" && req.body.apiKey.trim()) ? req.body.apiKey.trim() : (stored.llm.apiKey || globalKey);
      const modelsUrl = `${baseUrl}/models`;
      const proxyUrl = stored.proxy?.url && stored.proxy?.applyTo?.llm ? stored.proxy.url : undefined;

      const response = await fetchWithProxy(
        modelsUrl,
        {
          method: "GET",
          headers: {
            "Authorization": `Bearer ${apiKey}`,
            "Content-Type": "application/json"
          }
        },
        proxyUrl
      );

      if (!response.ok) {
        const body = await response.text().catch(() => "");
        res.status(response.status).json({
          error: `获取模型列表失败：HTTP ${response.status}`,
          details: body.slice(0, 500)
        });
        return;
      }

      const data = await response.json() as { data?: Array<{ id: string }> };
      const models = (data.data || []).map((m) => m.id).filter(Boolean);
      res.json({ models });
    } catch (error) {
      next(error);
    }
  });
}
