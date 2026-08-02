export type AudioFormat = "wav" | "pcm";

export type AudioResult = {
  audioDataUrl: string;
  durationMs?: number;
};

export type VoiceDesignParams = {
  text: string;
  voiceDescription: string;
  instruction?: string;
  format?: AudioFormat;
};

export type VoiceCloneParams = {
  text: string;
  referenceAudioDataUrl: string;
  referenceAudioMimeType?: string;
  instruction?: string;
  format?: AudioFormat;
};

export type SynthesizeParams = {
  text: string;
  voice: string;
  instruction?: string;
  format?: AudioFormat;
};

export type SynthesizeSfxParams = {
  description: string;
  seconds?: number;
  steps?: number;
  cfgScale?: number;
  sigmaShift?: number;
  seed?: number;
};

export type TtsProviderConfig = {
  name: string;
  baseUrl: string;
  model: string;
  apiKey?: string;
};

export interface TtsProvider {
  readonly name: string;
  voiceDesign(params: VoiceDesignParams): Promise<AudioResult>;
  voiceClone(params: VoiceCloneParams): Promise<AudioResult>;
  synthesize(params: SynthesizeParams): Promise<AudioResult>;
  synthesizeSfx?(params: SynthesizeSfxParams): Promise<AudioResult>;
}
