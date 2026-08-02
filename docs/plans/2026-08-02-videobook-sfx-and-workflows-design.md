# 设计：SFX 可选支持 + ComfyUI 工作流可配置化

日期：2026-08-02
状态：已批准

## 背景

漫剧管线已支持逐条台词（utterance）TTS 生成 + ffmpeg 混流（BGM ducking + 台词顺次叠加 + SFX 独立音轨）。当前缺口：

1. **SFX 不可生成**——pipeline 只处理 dialogue/voiceover，`kind === "sfx"` 的 utterance 被过滤掉。音效必须手动上传。
2. **工作流硬编码**——`backendForWs` 固定使用 `t2i_scene_api.json` + `i2v_video_api.json`（Sulphur2/LTXV）。更换模型（如未来支持视频+音频+音效联合生成的工作流）需要改代码。

用户目标：

- SFX 可选支持，MOSS-SoundEffect 生成（本地部署已具备）
- 工作流可配置化，预留未来模型能力（如 Wan / 联合 A/V 模型）的扩展点

## 关键发现（本地 MOSS 服务）

- `serve_tts.py`(:8085) 是主入口，`model="moss-sfx"` 请求代理到 `serve_sfx.py`(:8087, PyTorch ROCm)
- `run_moss_tts.sh --with-sfx` 一键启动双服务（MI50 Vulkan TTS + R9700 ROCm SFX）
- SFX 请求：`POST /v1/audio/speech`，body `{ model: "moss-sfx", input: 描述, seconds, steps, cfg_scale, sigma_shift, seed }`
- 返回 wav + `X-Duration-Sec` 响应头
- **与 TTS 同一 OpenAI 兼容端点，同一 baseUrl**——现有 `MossTtsProvider` 可复用，仅需 `model` 切换

## 架构总览

```
工作流注册表 (server/comfyui/workflows.ts)
   ├─ sulphur2 ← 默认：image=t2i, video=i2v, hasNativeAudio=true, acceptsDialogueAudio=false, hasNativeSfx=false
   └─ (未来) wan_joint_av ← acceptsDialogueAudio=true, hasNativeSfx=true

videobook workspace 新增字段:
   workflowId: string   ← 每 workspace 选用工作流，默认 sulphur2
   enableSfx: boolean   ← 是否生成 SFX（hasNativeSfx=false 时才有意义）

能力位驱动生成决策:
   scene_video:
     hasNativeAudio && !acceptsDialogueAudio → 视频自带 BGM，台词走 ffmpeg 混流（当前 sulphur2）
     acceptsDialogueAudio → 台词音频注入视频工作流（未来预留）
   scene_audio 的 sfx utterance:
     hasNativeSfx → 跳过 SFX 生成（模型自带）
     !hasNativeSfx && enableSfx → 走 Moss-SFX provider（model=moss-sfx）
     !hasNativeSfx && !enableSfx → sfx utterance 标 skipped
```

## 一、工作流注册表

新建 `server/comfyui/workflows.ts`：

```typescript
export interface WorkflowCapabilities {
  hasNativeAudio: boolean;        // 模型自带音轨
  acceptsDialogueAudio: boolean;  // 可注入台词音频
  hasNativeSfx: boolean;          // 模型自带音效
}

export interface WorkflowDef {
  id: string;
  name: string;
  description: string;
  imageTemplate?: string;         // templates/ 下文件名
  videoTemplate?: string;
  imageCheckpoint?: string;
  videoCheckpoint?: string;
  capabilities: WorkflowCapabilities;
}

export const WORKFLOW_REGISTRY: Record<string, WorkflowDef> = {
  sulphur2: {
    id: "sulphur2", name: "Sulphur2 (LTXV)",
    imageTemplate: "t2i_scene_api.json",
    videoTemplate: "i2v_video_api.json",
    videoCheckpoint: "sulphur_dev_fp8mixed.safetensors",
    capabilities: { hasNativeAudio: true, acceptsDialogueAudio: false, hasNativeSfx: false },
  },
};

export const DEFAULT_WORKFLOW_ID = "sulphur2";
export function getWorkflow(id?: string): WorkflowDef {
  return WORKFLOW_REGISTRY[id || DEFAULT_WORKFLOW_ID] || WORKFLOW_REGISTRY[DEFAULT_WORKFLOW_ID];
}
```

`backendForWs` 改为读取 `getWorkflow(ws.workflowId)` 的模板与 checkpoint。

## 二、Workspace 字段

`StoredVideobookWorkspace` 新增：

```typescript
workflowId?: string;
enableSfx?: boolean;
```

- `POST /api/videobook` 创建时注入 `workflowId: DEFAULT_WORKFLOW_ID`、`enableSfx: false`
- `normalizeStoredWorkspace` 兼容缺失字段（undefined 即默认）

## 三、MossTtsProvider 新增 synthesizeSfx

`server/providers/moss-tts.ts`：

```typescript
async synthesizeSfx(params: {
  description: string;
  seconds?: number;
  steps?: number;
  cfgScale?: number;
  sigmaShift?: number;
  seed?: number;
}): Promise<AudioResult>
```

- 请求 `POST /v1/audio/speech`，body `{ model: "moss-sfx", input: description, seconds, steps, cfg_scale, sigma_shift, seed }`
- 复用 `request()` 能力（可扩展参数）或独立实现
- 返回 wav + `durationMs`（已有 `X-Duration-Sec` 解析）

mimo provider 实现同名方法并抛「不支持音效生成」错误，保持 `TtsProvider` 接口一致（接口加可选方法或扩展类）。

## 四、SFX 生成端点

`server/services/tts.ts` 新增：

```typescript
export async function synthesizeSfx(params: {
  description: string;
  seconds?: number;
  outputPath: string;
  dataDir: string;
}): Promise<void>
```

- `createProviderFromRequest` → 若 `provider instanceof MossTtsProvider` 调其 `synthesizeSfx`
- 否则抛「当前 TTS provider 不支持音效生成」
- 写入 outputPath

修改 `POST /api/videobook/:id/scenes/:sceneId/audio`：

- 同时处理 sfxUtts（`kind === "sfx"` 且 `description` 非空）
- 仅当 `ws.enableSfx && !workflow.hasNativeSfx` 时生成；否则标 `skipped`
- SFX 的 `audioDuration` 只存 utterance 自身，**不计入** `scene.audioDuration`（不影响视频时长，渲染时独立混入——保持现有语义）

## 五、前端

1. **设置面板「ComfyUI」Tab**：显示可用工作流列表 + SFX 服务可用性探测（`GET /v1/models` 检查 `moss-sfx`）
2. **videobook 设置区**：workflowId 下拉（列出注册表）+ enableSfx 开关
3. **StepAudio**：sfx utterance 行显示状态（ready/skipped/error），随场景生成一起触发

## 六、能力位驱动的管线集成（本次仅 sulphur2 分支）

- `scene_video`：`hasNativeAudio && !acceptsDialogueAudio` → 维持现状（视频自带 BGM + ffmpeg 混台词）
- `scene_audio` SFX：如上四节决策
- 未来 `acceptsDialogueAudio` 工作流：预留音频注入点，本次不实现完整路径

## 测试与验证

- `npx tsc --noEmit`
- 手动：moss-tts 服务（`--with-sfx`）验证 SFX 生成 + 渲染混流

## 不做（YAGNI）

- 不实现 `acceptsDialogueAudio` 完整注入路径（未来模型再迭代）
- 不做 ComfyUI `/object_info` 自动能力探测（注册表手工声明足够）
- 不做独立 SFX provider 抽象（复用 moss-tts provider + model 切换已够）
