export interface WorkflowCapabilities {
  hasNativeAudio: boolean;
  acceptsDialogueAudio: boolean;
  hasNativeSfx: boolean;
}

export interface WorkflowDef {
  id: string;
  name: string;
  description: string;
  imageTemplate?: string;
  videoTemplate?: string;
  imageCheckpoint?: string;
  videoCheckpoint?: string;
  capabilities: WorkflowCapabilities;
}

export const WORKFLOW_REGISTRY: Record<string, WorkflowDef> = {
  sulphur2: {
    id: "sulphur2",
    name: "Sulphur2 (LTXV)",
    description: "LTXV 视频+音频联合生成，音频为模型自带 BGM（不可注入台词），无原生音效",
    imageTemplate: "t2i_scene_api.json",
    videoTemplate: "i2v_video_api.json",
    imageCheckpoint: "laowang_ARCH_MIX_V0.3.safetensors",
    videoCheckpoint: "sulphur_dev_fp8mixed.safetensors",
    capabilities: { hasNativeAudio: true, acceptsDialogueAudio: false, hasNativeSfx: false },
  },
};

export const DEFAULT_WORKFLOW_ID = "sulphur2";

export function getWorkflow(id?: string): WorkflowDef {
  return WORKFLOW_REGISTRY[id || DEFAULT_WORKFLOW_ID] || WORKFLOW_REGISTRY[DEFAULT_WORKFLOW_ID];
}

export function listWorkflows(): WorkflowDef[] {
  return Object.values(WORKFLOW_REGISTRY);
}
