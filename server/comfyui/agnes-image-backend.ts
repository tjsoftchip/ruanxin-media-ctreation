import type { IImageBackend, ImageGenRequest, ImageGenResult } from "./backend-types";
import { fetchWithProxy } from "../proxy.js";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

export class AgnesImageBackend implements IImageBackend {
  readonly name = "agnes-image";

  constructor(
    private apiKey: string,
    private baseUrl: string = "https://apihub.agnes-ai.com/v1",
    private proxyUrl?: string,
    private model: string = "agnes-image-2.1-flash"
  ) {}

  async generateImage(request: ImageGenRequest): Promise<ImageGenResult> {
    const { prompt, referenceImages, extra, outputDir, outputName } = request;
    
    // Build request body
    const body: Record<string, unknown> = {
      model: this.model,
      prompt,
      size: (extra?.size as string) || "2K",
      ratio: (extra?.ratio as string) || "16:9",
    };

     // Image-to-image or multi-image composition
    if (referenceImages && referenceImages.length > 0) {
      const images: string[] = [];
      for (const ref of referenceImages) {
        if (ref.imagePath.startsWith("data:")) {
          // Already a base64 data URI
          images.push(ref.imagePath);
        } else if (ref.imagePath.startsWith("http")) {
          // Download from URL
          const res = await fetchWithProxy(ref.imagePath, {}, this.proxyUrl);
          if (!res.ok) throw new Error(`Failed to download reference image: ${res.status}`);
          const buffer = Buffer.from(await res.arrayBuffer());
          const ext = ref.imagePath.split(".").pop()?.toLowerCase() || "png";
          const mimeType = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : "image/png";
          images.push(`data:${mimeType};base64,${buffer.toString("base64")}`);
        } else if (path.isAbsolute(ref.imagePath) || ref.imagePath.startsWith("./") || ref.imagePath.startsWith("../")) {
          // Read from local filesystem
          const imageBuffer = await readFile(ref.imagePath);
          const base64 = imageBuffer.toString("base64");
          const ext = ref.imagePath.split(".").pop()?.toLowerCase() || "png";
          const mimeType = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : "image/png";
          images.push(`data:${mimeType};base64,${base64}`);
        } else {
          // Reject strings that look like text prompts (not a valid image source)
          throw new Error(`Invalid image reference (not a file path, URL, or data URI): ${ref.imagePath.slice(0, 80)}`);
        }
      }
      body.extra_body = {
        image: images,
        response_format: "b64_json",
      };
    } else {
      // Text-to-image, use URL output
      body.extra_body = {
        response_format: "url",
      };
    }

    const response = await fetchWithProxy(
      `${this.baseUrl}/images/generations`,
      {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
      this.proxyUrl
    );

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      throw new Error(`Agnes Image API error: ${response.status} ${errorText}`);
    }

    const data = await response.json() as {
      data: Array<{ url?: string; b64_json?: string }>;
    };

    const firstResult = data.data?.[0];
    if (!firstResult) {
      throw new Error("No image returned from Agnes API");
    }

    let imagePath: string;
    if (firstResult.b64_json) {
      imagePath = `data:image/png;base64,${firstResult.b64_json}`;
    } else if (firstResult.url) {
      // Download URL result and save as local file (URLs may be temporary)
      const downloadRes = await fetchWithProxy(firstResult.url, {}, this.proxyUrl);
      if (!downloadRes.ok) {
        throw new Error(`Failed to download image from Agnes URL: ${downloadRes.status}`);
      }
      const imgBuffer = Buffer.from(await downloadRes.arrayBuffer());
      if (outputDir && outputName) {
        await mkdir(outputDir, { recursive: true });
        const ext = ".png";
        imagePath = path.join(outputDir, `${outputName}${ext}`);
        await writeFile(imagePath, imgBuffer);
      } else {
        imagePath = `data:image/png;base64,${imgBuffer.toString("base64")}`;
      }
    } else {
      throw new Error("No image data or URL returned from Agnes API");
    }

    return {
      imagePath,
      provider: this.name,
      model: this.model,
    };
  }

  async healthCheck(): Promise<boolean> {
    try {
      const response = await fetchWithProxy(
        `${this.baseUrl}/models`,
        {
          method: "GET",
          headers: {
            "Authorization": `Bearer ${this.apiKey}`,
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