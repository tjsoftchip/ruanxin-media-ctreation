import path from "node:path";
import { writeFile, mkdir } from "node:fs/promises";
import { ComfyUIClient } from "./client.js";
import type { ComfyWorkflow } from "./types.js";
import type { IImageBackend, IVideoBackend, ImageGenRequest, ImageGenResult, VideoGenRequest, VideoGenResult } from "./backend-types.js";

export class ComfyUIBackend implements IImageBackend, IVideoBackend {
  readonly name = "comfyui";
  private client: ComfyUIClient;
  private t2iTemplate: ComfyWorkflow;
  private i2vTemplate: ComfyWorkflow;

  constructor(
    baseUrl: string,
    t2iTemplatePath: string,
    i2vTemplatePath: string,
  ) {
    this.client = new ComfyUIClient(baseUrl);
    this.t2iTemplate = ComfyUIClient.loadTemplate(t2iTemplatePath);
    this.i2vTemplate = ComfyUIClient.loadTemplate(i2vTemplatePath);
  }

  async healthCheck(): Promise<boolean> {
    return this.client.checkAlive();
  }

  async generateImage(request: ImageGenRequest): Promise<ImageGenResult> {
    const injections: Record<string, unknown> = {
      PROMPT: request.prompt,
      CHECKPOINT: request.checkpoint || process.env.COMFYUI_IMAGE_CHECKPOINT || "laowang_ARCH_MIX_V0.3.safetensors",
    };

    if (request.referenceImages?.length) {
      for (let i = 0; i < request.referenceImages.length; i++) {
        const ref = request.referenceImages[i];
        if (ref.imagePath) {
          const uploaded = await this.client.uploadImage(ref.imagePath);
          injections[`REF_IMAGE_${i}`] = uploaded;
        }
      }
    }

    const workflow = ComfyUIClient.injectInputs(this.t2iTemplate, injections);

    const promptId = await this.client.queueWorkflow(workflow);
    const history = await this.client.waitForResult(promptId);

    const images = history.outputs?.["7"]?.images
      || history.outputs?.[Object.keys(history.outputs)[0]]?.images;
    if (!images?.length) throw new Error("ComfyUI 未返回图片");

    const imgData = await this.client.downloadResult(
      images[0].filename, images[0].subfolder, images[0].type
    );
    await mkdir(request.outputDir, { recursive: true });
    const ext = path.extname(images[0].filename) || ".png";
    const outputPath = path.join(request.outputDir, `${request.outputName}${ext}`);
    await writeFile(outputPath, Buffer.from(imgData));

    return { imagePath: outputPath, provider: "comfyui" };
  }

  async generateVideo(request: VideoGenRequest): Promise<VideoGenResult> {
    const uploadedName = await this.client.uploadImage(request.imagePath);

    const injections: Record<string, unknown> = {
      PROMPT: request.prompt,
      INPUT_IMAGE: uploadedName,
      CHECKPOINT: request.checkpoint || process.env.COMFYUI_VIDEO_CHECKPOINT || "sulphur_dev_fp8mixed.safetensors",
    };

    if (request.lastFrameImagePath) {
      const lastFrameUploaded = await this.client.uploadImage(request.lastFrameImagePath);
      injections["LAST_FRAME_IMAGE"] = lastFrameUploaded;
    }

    const workflow = ComfyUIClient.injectInputs(this.i2vTemplate, injections);

    const promptId = await this.client.queueWorkflow(workflow);
    const history = await this.client.waitForResult(promptId);

    const out = history.outputs?.["45"]
      || history.outputs?.[Object.keys(history.outputs).find((k) => history.outputs[k]?.videos || history.outputs[k]?.images) || ""];
    const videos = out?.videos || out?.images;
    if (!videos?.length) throw new Error("ComfyUI 未返回视频");

    const videoData = await this.client.downloadResult(
      videos[0].filename, videos[0].subfolder, videos[0].type
    );
    await mkdir(request.outputDir, { recursive: true });
    const ext = path.extname(videos[0].filename) || ".mp4";
    const outputPath = path.join(request.outputDir, `${request.outputName}${ext}`);
    await writeFile(outputPath, Buffer.from(videoData));

    return { videoPath: outputPath, provider: "comfyui" };
  }
}

const backendCache = new Map<string, ComfyUIBackend>();

export function getComfyUIBackend(
  baseUrl: string,
  t2iTemplatePath: string,
  i2vTemplatePath: string,
): ComfyUIBackend {
  const key = `${baseUrl}::${t2iTemplatePath}::${i2vTemplatePath}`;
  let backend = backendCache.get(key);
  if (!backend) {
    backend = new ComfyUIBackend(baseUrl, t2iTemplatePath, i2vTemplatePath);
    backendCache.set(key, backend);
  }
  return backend;
}
