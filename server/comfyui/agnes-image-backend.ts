import type { IImageBackend, ImageGenRequest, ImageGenResult } from "./backend-types";
import { fetchWithProxy } from "../proxy.js";
import { readFile } from "node:fs/promises";

export class AgnesImageBackend implements IImageBackend {
  readonly name = "agnes-image";

  constructor(
    private apiKey: string,
    private baseUrl: string = "https://apihub.agnes-ai.com/v1",
    private proxyUrl?: string
  ) {}

  async generateImage(request: ImageGenRequest): Promise<ImageGenResult> {
    const { prompt, referenceImages, extra } = request;
    
    // Build request body
    const body: Record<string, unknown> = {
      model: "agnes-image-2.1-flash",
      prompt,
      size: (extra?.size as string) || "2K",
      ratio: (extra?.ratio as string) || "16:9",
    };

    // Image-to-image or multi-image composition
    if (referenceImages && referenceImages.length > 0) {
      const images: string[] = [];
      for (const ref of referenceImages) {
        // Read image file and convert to base64 data URI
        const imageBuffer = await readFile(ref.imagePath);
        const base64 = imageBuffer.toString("base64");
        const ext = ref.imagePath.split(".").pop()?.toLowerCase() || "png";
        const mimeType = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : "image/png";
        images.push(`data:${mimeType};base64,${base64}`);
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

    // Return base64 or URL
    const imagePath = firstResult.b64_json
      ? `data:image/png;base64,${firstResult.b64_json}`
      : firstResult.url || "";

    return {
      imagePath,
      provider: this.name,
      model: "agnes-image-2.1-flash",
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