import type { Express, NextFunction } from "express";
import { getLlmConfig, buildLlmPayload, buildLlmHeaders, isMimoModel } from "../services/llm.js";
import { fetchWithProxy } from "../proxy.js";
import { parseJson } from "../util.js";
import type { MimoResponse } from "../types.js";

export function registerLlmRoutes(app: Express): void {
  app.post("/api/llm/chat", async (req, res, next) => {
    try {
      const llm = await getLlmConfig(req);
      if (!llm.apiKey) {
        res.status(500).json({ error: "LLM API Key 未配置。" });
        return;
      }

      const messages = req.body?.messages;
      if (!Array.isArray(messages) || messages.length === 0) {
        res.status(400).json({ error: "messages 不能为空。" });
        return;
      }

      const temperature = typeof req.body?.temperature === "number" ? req.body.temperature : 0.7;
      const maxTokens = typeof req.body?.maxTokens === "number" ? req.body.maxTokens : undefined;
      const modelOverride = typeof req.body?.model === "string" && req.body.model.trim() ? req.body.model.trim() : undefined;

      const payload = buildLlmPayload(
        modelOverride || llm.modelName,
        messages,
        { temperature }
      );
      if (maxTokens) {
        (payload as Record<string, unknown>).max_tokens = maxTokens;
      }

      let upstreamResponse;
      try {
        upstreamResponse = await fetchWithProxy(`${llm.baseUrl}/chat/completions`, {
          method: "POST",
          headers: buildLlmHeaders(llm.apiKey),
          body: JSON.stringify(payload)
        }, llm.proxyUrl);
      } catch (fetchError) {
        const detail = fetchError instanceof Error ? fetchError.message : String(fetchError);
        res.status(502).json({ error: `无法连接LLM服务 (${llm.baseUrl})`, details: detail });
        return;
      }

      const responseText = await upstreamResponse.text();
      if (!upstreamResponse.ok) {
        res.status(upstreamResponse.status).json({ error: "LLM调用失败", details: responseText });
        return;
      }

      const parsed = parseJson(responseText) as MimoResponse & { usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } };
      const content = parsed?.choices?.[0]?.message?.content || "";
      const usage = parsed?.usage;
      res.json({
        content,
        tokens: usage ? {
          prompt: usage.prompt_tokens ?? 0,
          completion: usage.completion_tokens ?? 0,
          total: usage.total_tokens ?? 0
        } : undefined,
        raw: parsed
      });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/llm/chat/stream", async (req, res, next) => {
    try {
      const llm = await getLlmConfig(req);
      if (!llm.apiKey) {
        res.status(500).json({ error: "LLM API Key 未配置。" });
        return;
      }

      const messages = req.body?.messages;
      if (!Array.isArray(messages) || messages.length === 0) {
        res.status(400).json({ error: "messages 不能为空。" });
        return;
      }

      const temperature = typeof req.body?.temperature === "number" ? req.body.temperature : 0.7;
      const modelOverride = typeof req.body?.model === "string" && req.body.model.trim() ? req.body.model.trim() : undefined;

      const payload: Record<string, unknown> = {
        model: modelOverride || llm.modelName,
        messages,
        temperature,
        stream: true
      };
      if (isMimoModel(modelOverride || llm.modelName)) {
        payload.thinking = { type: "disabled" };
      }

      let upstreamResponse;
      try {
        upstreamResponse = await fetchWithProxy(`${llm.baseUrl}/chat/completions`, {
          method: "POST",
          headers: buildLlmHeaders(llm.apiKey),
          body: JSON.stringify(payload)
        }, llm.proxyUrl);
      } catch (fetchError) {
        const detail = fetchError instanceof Error ? fetchError.message : String(fetchError);
        res.status(502).json({ error: `无法连接LLM服务 (${llm.baseUrl})`, details: detail });
        return;
      }

      if (!upstreamResponse.ok) {
        const body = await upstreamResponse.text().catch(() => "");
        res.status(upstreamResponse.status).json({ error: "LLM调用失败", details: body });
        return;
      }

      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");

      const reader = upstreamResponse.body?.getReader();
      if (!reader) {
        res.end();
        return;
      }

      const decoder = new TextDecoder();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunk = decoder.decode(value, { stream: true });
          res.write(chunk);
        }
      } catch {
        // 流中断
      }
      res.end();
    } catch (error) {
      next(error);
    }
  });
}
