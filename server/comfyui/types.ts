export interface ComfyWorkflowNode {
  class_type: string;
  inputs: Record<string, unknown>;
  _meta?: { title: string };
}

export type ComfyWorkflow = Record<string, ComfyWorkflowNode>;

export interface ComfyPromptResponse {
  prompt_id: string;
  number: number;
  node_errors: Record<string, unknown>;
}

export interface ComfyOutputFile {
  filename: string;
  subfolder: string;
  type: string;
}

export interface ComfyHistoryItem {
  prompt_id: string;
  outputs: Record<string, {
    images?: ComfyOutputFile[];
    videos?: ComfyOutputFile[];
    audio?: ComfyOutputFile[];
  }>;
  status: { completed: boolean; messages?: unknown[] };
}

export interface ComfySystemStats {
  system: { os: string; python_version: string };
  devices: Array<{ name: string; vram_total: number; vram_free: number }>;
}
