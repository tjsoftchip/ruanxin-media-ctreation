import { readFile } from "node:fs/promises";
import path from "node:path";
import { type TtsProvider } from "./types";
import { MimoTtsProvider, type MimoConfig } from "./mimo";
import { MossTtsProvider, type MossTtsConfig } from "./moss-tts";

export { type TtsProvider } from "./types";

const DEFAULT_MIMO_ENDPOINT = "https://api.xiaomimimo.com/v1/chat/completions";

export type TtsProviderSettings = {
  name: string;
  baseUrl?: string;
  model?: string;
  apiKey?: string;
};

type StoredSettings = {
  apiKey?: string;
  apiEndpoint?: string;
  ttsProvider?: TtsProviderSettings;
  proxy?: {
    url: string;
    applyTo: { llm: boolean; image: boolean; video: boolean; tts: boolean };
  };
};

export function getDefaultTtsProviderSettings(): TtsProviderSettings {
  return { name: "mimo" };
}

/**
 * Create a TTS provider from settings.
 * For MiMo: uses root-level apiKey/apiEndpoint (with request header fallback).
 * For other providers: uses ttsProvider config from settings.
 */
export function createProvider(
  settings: StoredSettings,
  requestHeaders?: { "x-api-key"?: string; "x-api-endpoint"?: string }
): TtsProvider {
  const ttsCfg = settings.ttsProvider || getDefaultTtsProviderSettings();
  const providerName = ttsCfg.name;

  switch (providerName) {
    case "moss-tts": {
      const baseUrl = ttsCfg.baseUrl || "http://localhost:8085";
      const model = ttsCfg.model || "moss-tts";
      const audioCacheDir = path.resolve(process.cwd(), "data", "audio", "moss-ref");
      const proxyUrl = settings.proxy?.url && settings.proxy?.applyTo?.tts ? settings.proxy.url : undefined;
      return new MossTtsProvider({ baseUrl, model, audioCacheDir, proxyUrl });
    }

    case "mimo":
    default: {
      const headerKey = requestHeaders?.["x-api-key"];
      const apiKey = (typeof headerKey === "string" && headerKey.trim())
        ? headerKey.trim()
        : ttsCfg.apiKey || settings.apiKey || process.env.MIMO_API_KEY || "";

      const headerEndpoint = requestHeaders?.["x-api-endpoint"];
      const apiEndpoint = (typeof headerEndpoint === "string" && headerEndpoint.trim())
        ? headerEndpoint.trim()
        : settings.apiEndpoint || DEFAULT_MIMO_ENDPOINT;

      if (!apiKey) {
        throw new Error("MIMO_API_KEY 未配置。请在设置中配置 API Key。");
      }

      const proxyUrl = settings.proxy?.url && settings.proxy?.applyTo?.tts ? settings.proxy.url : undefined;
      return new MimoTtsProvider({ apiKey, apiEndpoint, proxyUrl });
    }
  }
}

/**
 * Read settings and create a provider, with optional request header overrides.
 * Returns the provider and the raw config for the provider.
 */
export async function createProviderFromRequest(
  dataDir: string,
  requestHeaders?: { "x-api-key"?: string; "x-api-endpoint"?: string }
): Promise<TtsProvider> {
  const settingsFilePath = path.join(dataDir, "settings.json");
  let settings: StoredSettings = {};
  try {
    const raw = await readFile(settingsFilePath, "utf-8");
    settings = JSON.parse(raw) as StoredSettings;
  } catch { /* defaults apply */ }

  return createProvider(settings, requestHeaders);
}
