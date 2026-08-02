import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createProviderFromRequest } from "../providers/index.js";
import { MossTtsProvider } from "../providers/moss-tts.js";

const execFileAsync = promisify(execFile);

export type SynthesizeTtsParams = {
  text: string;
  outputPath: string;
  voice?: {
    voiceDescription?: string;
    referenceAudioUrl?: string;
  };
  instruction?: string;
  dataDir: string;
};

export async function synthesizeTts(params: SynthesizeTtsParams): Promise<void> {
  const { text, outputPath, voice, instruction, dataDir } = params;
  const provider = await createProviderFromRequest(dataDir);

  const dir = path.dirname(outputPath);
  await mkdir(dir, { recursive: true });

  const defaultInstruction = "请用自然流畅的语气朗读";
  let result;
  if (voice?.referenceAudioUrl) {
    result = await provider.voiceClone({
      text,
      referenceAudioDataUrl: voice.referenceAudioUrl,
      instruction: instruction || defaultInstruction,
    });
  } else if (voice?.voiceDescription) {
    result = await provider.voiceDesign({
      text,
      voiceDescription: voice.voiceDescription,
      instruction: instruction || defaultInstruction,
    });
  } else {
    result = await provider.synthesize({
      text,
      voice: "default",
      instruction: instruction || defaultInstruction,
    });
  }

  const base64Match = result.audioDataUrl.match(/^data:[^;]+;base64,(.+)$/);
  if (base64Match) {
    await writeFile(outputPath, base64Match[1], "base64");
  } else {
    throw new Error("TTS 返回的音频数据格式异常，非 base64 data URL。");
  }
}

export type SynthesizeSfxParams = {
  description: string;
  seconds?: number;
  outputPath: string;
  dataDir: string;
};

export async function synthesizeSfx(params: SynthesizeSfxParams): Promise<void> {
  const { description, seconds, outputPath, dataDir } = params;
  const provider = await createProviderFromRequest(dataDir);
  if (!(provider instanceof MossTtsProvider) || typeof provider.synthesizeSfx !== "function") {
    throw new Error("当前 TTS provider 不支持音效生成，请配置 moss-tts provider");
  }

  const dir = path.dirname(outputPath);
  await mkdir(dir, { recursive: true });

  const result = await provider.synthesizeSfx({ description, seconds });

  const base64Match = result.audioDataUrl.match(/^data:[^;]+;base64,(.+)$/);
  if (base64Match) {
    await writeFile(outputPath, base64Match[1], "base64");
  } else {
    throw new Error("SFX 返回的音频数据格式异常，非 base64 data URL。");
  }
}

export async function getAudioDuration(audioPath: string): Promise<number> {
  try {
    const { stdout } = await execFileAsync("ffprobe", [
      "-v", "error",
      "-show_entries", "format=duration",
      "-of", "default=noprint_wrappers=1:nokey=1",
      audioPath,
    ]);
    const seconds = parseFloat(stdout.trim());
    return isNaN(seconds) ? 5 : Math.ceil(seconds);
  } catch {
    return 5;
  }
}
