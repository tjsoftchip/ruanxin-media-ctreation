import type { IVideoBackend, VideoGenRequest, VideoGenResult } from "./backend-types";
import { fetchWithProxy } from "../proxy.js";
import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";

export class AgnesVideoBackend implements IVideoBackend {
  readonly name = "agnes-video";

  constructor(
    private apiKey: string,
    private baseUrl: string = "https://apihub.agnes-ai.com/v1",
    private proxyUrl?: string,
    private model: string = "agnes-video-v2.0"
  ) {}

  async generateVideo(request: VideoGenRequest): Promise<VideoGenResult> {
    const { prompt, imagePath, outputDir, outputName, lastFrameImagePath, targetDuration } = request;

    // Calculate frames (8n + 1 rule)
    const frameRate = 24;
    const durationSeconds = targetDuration || 5;
    let numFrames = Math.round(durationSeconds * frameRate);
    numFrames = Math.min(441, Math.max(1, Math.floor((numFrames - 1) / 8) * 8 + 1));

    // Build request body
    const body: Record<string, unknown> = {
      model: this.model,
      prompt,
      num_frames: numFrames,
      frame_rate: frameRate,
      width: 1152,
      height: 768,
    };

    // Keyframes mode (when lastFrameImagePath is provided)
    if (lastFrameImagePath && imagePath) {
      body.extra_body = {
        image: [imagePath, lastFrameImagePath],
        mode: "keyframes",
      };
    } else if (imagePath) {
      // Image-to-video
      body.image = imagePath;
    }

    // Create task
    const createResponse = await fetchWithProxy(
      `${this.baseUrl}/videos`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
      this.proxyUrl
    );

    if (!createResponse.ok) {
      const errorText = await createResponse.text().catch(() => "");
      throw new Error(`Agnes Video API error: ${createResponse.status} ${errorText}`);
    }

    const createData = (await createResponse.json()) as {
      video_id: string;
      task_id: string;
    };

    const videoId = createData.video_id || createData.task_id;

    // Poll task status
    const maxWaitMs = 5 * 60 * 1000; // 5 minute timeout
    const pollIntervalMs = 3000;
    const startTime = Date.now();

    while (Date.now() - startTime < maxWaitMs) {
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));

      const statusResponse = await fetchWithProxy(
        `https://apihub.agnes-ai.com/agnesapi?video_id=${videoId}`,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
          },
        },
        this.proxyUrl
      );

      if (!statusResponse.ok) continue;

      const statusData = (await statusResponse.json()) as {
        status: string;
        progress: number;
        url?: string;
        metadata?: { url?: string };
        error?: string;
      };

      if (statusData.status === "completed") {
        const videoUrl = statusData.url || statusData.metadata?.url;
        if (!videoUrl) {
          throw new Error("Video URL not found in completed task");
        }

        // Download video
        await mkdir(outputDir, { recursive: true });
        const outputPath = path.join(outputDir, `${outputName}.mp4`);

        const videoResponse = await fetchWithProxy(videoUrl, {}, this.proxyUrl);
        const buffer = Buffer.from(await videoResponse.arrayBuffer());
        await writeFile(outputPath, buffer);

        return {
          videoPath: outputPath,
          provider: this.name,
          model: this.model,
          durationSeconds: numFrames / frameRate,
        };
      }

      if (statusData.status === "failed") {
        throw new Error(`Agnes Video API task failed: ${statusData.error || "unknown error"}`);
      }
    }

    throw new Error("Video generation timeout");
  }

  async healthCheck(): Promise<boolean> {
    try {
      const response = await fetchWithProxy(
        `${this.baseUrl}/models`,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
          },
        },
        this.proxyUrl
      );
      return response.ok;
    } catch {
      return false;
    }
  }
}
