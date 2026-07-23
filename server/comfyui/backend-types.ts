export interface ImageGenRequest {
  prompt: string;
  outputDir: string;
  outputName: string;
  referenceImages?: { imagePath: string; label: string }[];
  checkpoint?: string;
  extra?: Record<string, unknown>;
}

export interface ImageGenResult {
  imagePath: string;
  provider: string;
  model?: string;
}

export interface VideoGenRequest {
  prompt: string;
  imagePath: string;
  outputDir: string;
  outputName: string;
  lastFrameImagePath?: string;
  targetDuration?: number;
  checkpoint?: string;
  extra?: Record<string, unknown>;
}

export interface VideoGenResult {
  videoPath: string;
  provider: string;
  model?: string;
  durationSeconds?: number;
}

export interface IImageBackend {
  readonly name: string;
  generateImage(request: ImageGenRequest): Promise<ImageGenResult>;
  healthCheck(): Promise<boolean>;
}

export interface IVideoBackend {
  readonly name: string;
  generateVideo(request: VideoGenRequest): Promise<VideoGenResult>;
  healthCheck(): Promise<boolean>;
}
