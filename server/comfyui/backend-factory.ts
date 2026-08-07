import path from "node:path";
import type { IImageBackend, IVideoBackend } from "./backend-types";
import type { StoredSettings } from "../types.js";
import { AgnesImageBackend } from "./agnes-image-backend.js";
import { AgnesVideoBackend } from "./agnes-video-backend.js";
import { ComfyUIBackend } from "./comfyui-backend.js";
import { getWorkflow } from "./workflows.js";

export function createImageBackend(
  settings: StoredSettings,
  comfyuiUrl: string,
  workflowId: string,
): IImageBackend {
  const backend = settings.videobook?.backend || "comfyui";

  if (backend === "agnes" && settings.agnes?.apiKey) {
    return new AgnesImageBackend(
      settings.agnes.apiKey,
      settings.agnes.baseUrl || "https://apihub.agnes-ai.com/v1",
      settings.proxy?.url && settings.proxy?.applyTo?.image ? settings.proxy.url : undefined,
      settings.agnes.imageModel || "agnes-image-2.1-flash",
    );
  }

  // Default ComfyUI
  const wf = getWorkflow(workflowId);
  return new ComfyUIBackend(
    comfyuiUrl,
    path.join(import.meta.dirname, "templates", wf.imageTemplate || ""),
    path.join(import.meta.dirname, "templates", wf.videoTemplate || ""),
  );
}

export function createVideoBackend(
  settings: StoredSettings,
  comfyuiUrl: string,
  workflowId: string,
): IVideoBackend {
  const backend = settings.videobook?.backend || "comfyui";

  if (backend === "agnes" && settings.agnes?.apiKey) {
    return new AgnesVideoBackend(
      settings.agnes.apiKey,
      settings.agnes.baseUrl || "https://apihub.agnes-ai.com/v1",
      settings.proxy?.url && settings.proxy?.applyTo?.video ? settings.proxy.url : undefined,
      settings.agnes.videoModel || "agnes-video-v2.0",
    );
  }

  // Default ComfyUI
  const wf = getWorkflow(workflowId);
  return new ComfyUIBackend(
    comfyuiUrl,
    path.join(import.meta.dirname, "templates", wf.imageTemplate || ""),
    path.join(import.meta.dirname, "templates", wf.videoTemplate || ""),
  );
}
