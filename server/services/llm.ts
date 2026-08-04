import type { MimoChatPayload, LlmSettings } from "../types.js";
import { readStoredSettings } from "./storage.js";
import { fetchWithProxy } from "../proxy.js";

export function isMimoModel(modelName: string): boolean {
  return modelName.startsWith("mimo-");
}

export function buildLlmPayload(
  modelName: string,
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
  options?: { temperature?: number; top_p?: number }
): MimoChatPayload {
  const payload: MimoChatPayload = {
    model: modelName,
    messages,
    ...options
  };
  if (isMimoModel(modelName)) {
    payload.thinking = { type: "disabled" };
  }
  return payload;
}

export function buildLlmHeaders(apiKey: string): Record<string, string> {
  return {
    "api-key": apiKey,
    "Authorization": `Bearer ${apiKey}`,
    "Content-Type": "application/json"
  };
}

export async function getLlmConfig(req: { headers: Record<string, string | string[] | undefined> }): Promise<LlmSettings & { proxyUrl?: string }> {
  const stored = await readStoredSettings();
  const headerKey = req.headers["x-api-key"];
  const globalKey = (typeof headerKey === "string" && headerKey.trim()) ? headerKey.trim() : stored.apiKey || process.env.MIMO_API_KEY || "";
  const llmKey = stored.llm.apiKey || globalKey;
  return {
    baseUrl: stored.llm.baseUrl,
    apiKey: llmKey,
    modelName: stored.llm.modelName,
    proxyUrl: stored.proxy?.url && stored.proxy?.applyTo?.llm ? stored.proxy.url : undefined,
  };
}
