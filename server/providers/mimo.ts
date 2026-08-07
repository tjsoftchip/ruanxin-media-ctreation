import { TtsProvider, type VoiceDesignParams, type VoiceCloneParams, type SynthesizeParams, type SynthesizeSfxParams, type AudioResult } from "./types";
import { fetchWithProxy } from "../proxy.js";

const MIMO_MODELS = {
  voiceDesign: "mimo-v2.5-tts-voicedesign",
  voiceClone: "mimo-v2.5-tts-voiceclone",
} as const;

export type MimoConfig = {
  apiKey: string;
  apiEndpoint: string;
  proxyUrl?: string;
};

type MimoPayload = {
  model: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  audio: {
    format: "wav";
    voice?: string;
  };
};

type MimoResponse = {
  choices?: Array<{
    message?: {
      audio?: {
        data?: string;
      };
    };
  }>;
};

function extractAudioData(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as MimoResponse;
  const data = candidate.choices?.[0]?.message?.audio?.data;
  return typeof data === "string" && data.length > 0 ? data : null;
}

async function mimoFetch(endpoint: string, apiKey: string, payload: MimoPayload, proxyUrl?: string): Promise<AudioResult> {
  const response = await fetchWithProxy(endpoint, {
    method: "POST",
    headers: {
      "api-key": apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  }, proxyUrl);

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`MiMo TTS 请求失败 (HTTP ${response.status}): ${text.slice(0, 500)}`);
  }

  const responseText = await response.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(responseText);
  } catch {
    throw new Error(`MiMo API 返回了非 JSON 响应: ${responseText.slice(0, 500)}`);
  }

  const audioData = extractAudioData(parsed);
  if (!audioData) {
    throw new Error("MiMo API 响应中没有音频数据 (choices[0].message.audio.data)");
  }

  return {
    audioDataUrl: `data:audio/wav;base64,${audioData}`,
  };
}

export class MimoTtsProvider implements TtsProvider {
  readonly name = "mimo";
  private config: MimoConfig;

  constructor(config: MimoConfig) {
    this.config = config;
  }

  async voiceDesign(params: VoiceDesignParams): Promise<AudioResult> {
    const { text, voiceDescription, instruction } = params;
    const userContent = instruction ? `${voiceDescription}\n\n${instruction}` : voiceDescription;

    const payload: MimoPayload = {
      model: MIMO_MODELS.voiceDesign,
      messages: [
        { role: "user", content: userContent },
        { role: "assistant", content: text },
      ],
      audio: { format: "wav" },
    };

    return mimoFetch(this.config.apiEndpoint, this.config.apiKey, payload, this.config.proxyUrl);
  }

  async voiceClone(params: VoiceCloneParams): Promise<AudioResult> {
    const { text, referenceAudioDataUrl, instruction } = params;

    const payload: MimoPayload = {
      model: MIMO_MODELS.voiceClone,
      messages: [
        { role: "user", content: instruction || "" },
        { role: "assistant", content: text },
      ],
      audio: {
        format: "wav",
        voice: referenceAudioDataUrl,
      },
    };

    return mimoFetch(this.config.apiEndpoint, this.config.apiKey, payload, this.config.proxyUrl);
  }

  async synthesize(params: SynthesizeParams): Promise<AudioResult> {
    return this.voiceDesign({
      text: params.text,
      voiceDescription: params.voice,
      instruction: params.instruction,
      format: params.format,
    });
  }

  async synthesizeSfx(_params: SynthesizeSfxParams): Promise<AudioResult> {
    throw new Error("当前 TTS provider (mimo) 不支持音效生成，请使用 moss-tts");
  }
}
