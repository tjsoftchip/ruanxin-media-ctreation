import { mkdir, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import { TtsProvider, type VoiceDesignParams, type VoiceCloneParams, type SynthesizeParams, type SynthesizeSfxParams, type AudioResult } from "./types";
import { fetchWithProxy } from "../proxy.js";

export type MossTtsConfig = {
  baseUrl: string;
  model: string;
  /** MOSS-TTS expects server file paths for reference audio */
  audioCacheDir: string;
  proxyUrl?: string;
};

function dataUrlToBuffer(dataUrl: string): { buffer: Buffer; mime: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    throw new Error("无效的 data URL 格式");
  }
  return {
    mime: match[1],
    buffer: Buffer.from(match[2], "base64"),
  };
}

async function ensureDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
}

export class MossTtsProvider implements TtsProvider {
  readonly name = "moss-tts";
  private config: MossTtsConfig;
  /** Cache: characterId → file path for reuse in batch generation */
  private refAudioCache = new Map<string, string>();

  constructor(config: MossTtsConfig) {
    this.config = config;
  }

  private async apiUrl(): Promise<string> {
    const base = this.config.baseUrl.replace(/\/$/, "");
    return `${base}/v1/audio/speech`;
  }

  private async request(
    input: string,
    options: {
      instruction?: string;
      referenceAudioPath?: string;
      language?: string;
      responseFormat?: string;
    } = {}
  ): Promise<AudioResult> {
    const body: Record<string, unknown> = {
      model: this.config.model,
      input,
      response_format: options.responseFormat || "wav",
    };

    if (options.instruction) {
      body.instruction = options.instruction;
    }

    if (options.referenceAudioPath) {
      body.reference_audio = options.referenceAudioPath;
    }

    if (options.language) {
      body.language = options.language;
    }

    const url = await this.apiUrl();
    const response = await fetchWithProxy(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }, this.config.proxyUrl);

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`MOSS-TTS 请求失败 (HTTP ${response.status}): ${text.slice(0, 500)}`);
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    const base64 = buffer.toString("base64");
    const durationMs = response.headers.get("X-Duration-Sec");
    return {
      audioDataUrl: `data:audio/wav;base64,${base64}`,
      durationMs: durationMs ? Math.round(parseFloat(durationMs) * 1000) : undefined,
    };
  }

  /** Save a data URL to a temp WAV file and return the file path */
  private async saveRefAudio(dataUrl: string, cacheKey?: string): Promise<string> {
    if (cacheKey && this.refAudioCache.has(cacheKey)) {
      return this.refAudioCache.get(cacheKey)!;
    }

    const { buffer } = dataUrlToBuffer(dataUrl);
    await ensureDir(this.config.audioCacheDir);
    const fileName = `moss-ref-${cacheKey || Date.now().toString(36)}.wav`;
    const filePath = path.join(this.config.audioCacheDir, fileName);
    await writeFile(filePath, buffer);

    if (cacheKey) {
      this.refAudioCache.set(cacheKey, filePath);
    }
    return filePath;
  }

  async voiceDesign(params: VoiceDesignParams): Promise<AudioResult> {
    return this.request(params.text, {
      instruction: params.voiceDescription,
      responseFormat: params.format,
    });
  }

  async voiceClone(params: VoiceCloneParams): Promise<AudioResult> {
    const refPath = await this.saveRefAudio(params.referenceAudioDataUrl);
    return this.request(params.text, {
      instruction: params.instruction,
      referenceAudioPath: refPath,
      responseFormat: params.format,
    });
  }

  /** For use in audiobook pipeline: clone with cached reference audio per character */
  async voiceCloneWithCache(
    text: string,
    referenceAudioDataUrl: string,
    characterId: string,
    instruction?: string
  ): Promise<AudioResult> {
    const refPath = await this.saveRefAudio(referenceAudioDataUrl, characterId);
    return this.request(text, {
      instruction,
      referenceAudioPath: refPath,
    });
  }

  async synthesize(params: SynthesizeParams): Promise<AudioResult> {
    return this.request(params.text, {
      instruction: params.instruction,
      responseFormat: params.format,
    });
  }

  async synthesizeSfx(params: SynthesizeSfxParams): Promise<AudioResult> {
    const { description, seconds, steps, cfgScale, sigmaShift, seed } = params;
    const base = this.config.baseUrl.replace(/\/$/, "");
    const url = `${base}/v1/audio/speech`;
    const body: Record<string, unknown> = {
      model: "moss-sfx",
      input: description,
      response_format: "wav",
      seconds: seconds ?? 5.0,
      steps: steps ?? 25,
      cfg_scale: cfgScale ?? 4.0,
      sigma_shift: sigmaShift ?? 5.0,
      seed: seed ?? 0,
    };
    const response = await fetchWithProxy(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }, this.config.proxyUrl);
    if (!response.ok) {
      const text = await response.text();
      throw new Error(`MOSS-SFX 请求失败 (HTTP ${response.status}): ${text.slice(0, 500)}`);
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    const base64 = buffer.toString("base64");
    const durationMs = response.headers.get("X-Duration-Sec");
    return {
      audioDataUrl: `data:audio/wav;base64,${base64}`,
      durationMs: durationMs ? Math.round(parseFloat(durationMs) * 1000) : undefined,
    };
  }

  /** Clean up temp reference audio files */
  async cleanup(): Promise<void> {
    for (const filePath of this.refAudioCache.values()) {
      try {
        await unlink(filePath);
      } catch { /* ignore */ }
    }
    this.refAudioCache.clear();
  }
}
