import { readFileSync } from "node:fs";
import path from "node:path";
import type { ComfyWorkflow, ComfyPromptResponse, ComfyHistoryItem, ComfySystemStats } from "./types";

export class ComfyUIClient {
  private baseUrl: string;

  constructor(baseUrl = "http://127.0.0.1:8188") {
    this.baseUrl = baseUrl;
  }

  async checkAlive(): Promise<boolean> {
    try {
      const res = await fetch(`${this.baseUrl}/system_stats`);
      return res.ok;
    } catch {
      return false;
    }
  }

  async getSystemStats(): Promise<ComfySystemStats> {
    const res = await fetch(`${this.baseUrl}/system_stats`);
    return res.json();
  }

  async uploadImage(imagePath: string, imageName?: string): Promise<string> {
    const form = new FormData();
    const buffer = readFileSync(imagePath);
    const blob = new Blob([buffer]);
    form.append("image", blob, imageName || path.basename(imagePath));
    const res = await fetch(`${this.baseUrl}/upload/image`, { method: "POST", body: form });
    if (!res.ok) throw new Error(`ComfyUI upload failed: ${res.status}`);
    const data = await res.json();
    return data.name as string;
  }

  async queueWorkflow(workflow: ComfyWorkflow, extraData?: Record<string, unknown>): Promise<string> {
    const payload: Record<string, unknown> = { prompt: workflow };
    if (extraData) payload.extra_data = extraData;
    const res = await fetch(`${this.baseUrl}/prompt`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`ComfyUI queue failed: ${res.status}`);
    const data: ComfyPromptResponse = await res.json();
    if (data.node_errors && Object.keys(data.node_errors).length > 0) {
      throw new Error(`ComfyUI node errors: ${JSON.stringify(data.node_errors)}`);
    }
    return data.prompt_id;
  }

  async waitForResult(promptId: string, pollMs = 1000, timeoutMs = 300000): Promise<ComfyHistoryItem> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const res = await fetch(`${this.baseUrl}/history/${promptId}`);
      if (!res.ok) { await sleep(pollMs); continue; }
      const history: Record<string, ComfyHistoryItem> = await res.json();
      const item = history[promptId];
      if (item && item.status.completed) return item;
      await sleep(pollMs);
    }
    throw new Error(`ComfyUI timeout after ${timeoutMs}ms for prompt ${promptId}`);
  }

  async downloadResult(filename: string, subfolder = "", type = "output"): Promise<ArrayBuffer> {
    const params = new URLSearchParams({ filename, type });
    if (subfolder) params.set("subfolder", subfolder);
    const res = await fetch(`${this.baseUrl}/view?${params.toString()}`);
    if (!res.ok) throw new Error(`ComfyUI download failed: ${res.status}`);
    return res.arrayBuffer();
  }

  static injectInputs(workflow: ComfyWorkflow, injections: Record<string, unknown>): ComfyWorkflow {
    const json = JSON.stringify(workflow);
    const replaced = json.replace(/__(\w+)__/g, (_, key) => {
      if (key in injections) return String(injections[key]);
      return `__${key}__`;
    });
    return JSON.parse(replaced);
  }

  static loadTemplate(templatePath: string): ComfyWorkflow {
    return JSON.parse(readFileSync(templatePath, "utf-8"));
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
