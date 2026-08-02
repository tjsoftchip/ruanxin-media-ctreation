# Videobook SFX 可选支持 + 工作流可配置化 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 为漫剧管线添加可选的 SFX（音效）生成能力（MOSS-SoundEffect，经现有 moss-tts provider 的 `model="moss-sfx"` 分支），并将 ComfyUI 工作流从硬编码改为 workspace 级可配置（能力位驱动），为未来支持视频+音频+音效联合生成的模型预留扩展点。

**Architecture:**
1. **工作流注册表** `server/comfyui/workflows.ts`——声明工作流模板/checkpoint/能力位（hasNativeAudio/acceptsDialogueAudio/hasNativeSfx），`backendForWs` 按 `ws.workflowId` 查表
2. **MossTtsProvider 扩展** `synthesizeSfx` 方法——`POST /v1/audio/speech` + `model:"moss-sfx"`，与 TTS 同一 baseUrl
3. **SFX 生成端点** `server/services/tts.ts` 新增 `synthesizeSfx` 函数 + `POST /api/videobook/:id/scenes/:sceneId/audio` 扩展处理 `kind==="sfx"` utterance
4. **前端**：videobook 设置区 workflowId 下拉 + enableSfx 开关；设置面板 ComfyUI Tab 显示工作流列表

**Tech Stack:** TypeScript, Express 5, React 19, ComfyUI workflow JSON 模板, MOSS-SoundEffect API

---

### Task 1: 工作流注册表

**Files:**
- Create: `server/comfyui/workflows.ts`
- Modify: `server/routes/videobook.ts:25-31` (backendForWs)

**Step 1: 创建工作流注册表**

创建 `server/comfyui/workflows.ts`：

```typescript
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
```

**Step 2: 修改 backendForWs**

`server/routes/videobook.ts:25-31` 改为：

```typescript
function backendForWs(ws: StoredVideobookWorkspace) {
  const wf = getWorkflow(ws.workflowId);
  return getComfyUIBackend(
    ws.comfyuiUrl,
    path.join(import.meta.dirname, "../comfyui/templates", wf.imageTemplate || ""),
    path.join(import.meta.dirname, "../comfyui/templates", wf.videoTemplate || ""),
  );
}
```

顶部 import 增加 `import { getWorkflow, listWorkflows, DEFAULT_WORKFLOW_ID } from "../comfyui/workflows.js";`

注意：`getComfyUIBackend` 缓存 key 是 baseUrl + 模板路径。工作流切换会因模板路径不同而自然换缓存。checkpoint 由端点单独传——**checkpoint 需要按工作流传递**。

`sulphur2` 工作流定义补充 imageCheckpoint：
```typescript
imageCheckpoint: "laowang_ARCH_MIX_V0.3.safetensors",
```

修改 4 处 checkpoint 读取（`server/routes/videobook.ts`）：
- Line 402 & 471 (batch-images, imageCheckpoint):
```typescript
checkpoint: String(req.body?.checkpoint || getWorkflow(ws.workflowId).imageCheckpoint || process.env.COMFYUI_IMAGE_CHECKPOINT || "laowang_ARCH_MIX_V0.3.safetensors"),
```
- Line 536 & 565 (batch-videos, videoCheckpoint):
```typescript
const wf = getWorkflow(ws.workflowId);
// (536)
const videoCheckpoint = String(req.body?.checkpoint || wf.videoCheckpoint || process.env.COMFYUI_VIDEO_CHECKPOINT || "sulphur_dev_fp8mixed.safetensors");
// (565)
const defaultCheckpoint = String(req.body?.checkpoint || wf.videoCheckpoint || process.env.COMFYUI_VIDEO_CHECKPOINT || "sulphur_dev_fp8mixed.safetensors");
```

**Step 3: 编译验证**

Run: `npx tsc --noEmit`
Expected: 无错误

**Step 4: 提交**

```bash
git add server/comfyui/workflows.ts server/routes/videobook.ts
git commit -m "feat: ComfyUI 工作流注册表 + backendForWs 按 workflowId 选择"
```

---

### Task 2: Workspace 级 workflowId + enableSfx

**Files:**
- Modify: `src/types/novel.ts:729-747` (StoredVideobookWorkspace)
- Modify: `server/routes/videobook.ts:89-113` (POST /api/videobook)
- Modify: `server/services/storage.ts:329-360` (normalizeStoredWorkspace videobook 分支)

**Step 1: 类型字段**

`StoredVideobookWorkspace` 新增：
```typescript
workflowId?: string;
enableSfx?: boolean;
```

**Step 2: 创建端点注入默认值**

`POST /api/videobook` workspace 对象新增：
```typescript
workflowId: DEFAULT_WORKFLOW_ID,
enableSfx: false,
```
（`DEFAULT_WORKFLOW_ID` 从 workflows.ts import）

**Step 3: normalize 兼容**

`server/services/storage.ts` videobook 分支返回对象新增：
```typescript
workflowId: typeof raw.workflowId === "string" ? raw.workflowId : undefined,
enableSfx: raw.enableSfx === true,
```

**Step 4: 编译验证**

Run: `npx tsc --noEmit`
Expected: 无错误

**Step 5: 提交**

```bash
git add src/types/novel.ts server/routes/videobook.ts server/services/storage.ts
git commit -m "feat: workspace 级 workflowId + enableSfx 字段"
```

---

### Task 3: MossTtsProvider 新增 synthesizeSfx

**Files:**
- Modify: `server/providers/moss-tts.ts`
- Modify: `server/providers/types.ts` (TtsProvider 接口加可选方法)
- Modify: `server/providers/mimo.ts` (抛"不支持音效"错误)

**Step 1: 接口扩展**

`server/providers/types.ts` 的 `TtsProvider` 接口新增可选方法：
```typescript
synthesizeSfx?(params: {
  description: string;
  seconds?: number;
  steps?: number;
  cfgScale?: number;
  sigmaShift?: number;
  seed?: number;
}): Promise<AudioResult>;
```

**Step 2: MossTtsProvider 实现**

`server/providers/moss-tts.ts` 新增：

```typescript
async synthesizeSfx(params: {
  description: string;
  seconds?: number;
  steps?: number;
  cfgScale?: number;
  sigmaShift?: number;
  seed?: number;
}): Promise<AudioResult> {
  const { description, seconds, steps, cfgScale, sigmaShift, seed } = params;
  const base = this.config.baseUrl.replace(/\/$/, "");
  const url = `${base}/v1/audio/speech`;
  const body: Record<string, unknown> = {
    model: "moss-sfx",
    input: description,
    response_format: "wav",
    seconds: seconds ?? 5.0,
    steps: steps ?? 25,
    cfg_scale: cfgScale ?? 4.0,
    sigma_shift: sigmaShift ?? 5.0,
    seed: seed ?? 0,
  };
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`MOSS-SFX 请求失败 (HTTP ${response.status}): ${text.slice(0, 500)}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  const base64 = buffer.toString("base64");
  const durationMs = response.headers.get("X-Duration-Sec");
  return {
    audioDataUrl: `data:audio/wav;base64,${base64}`,
    durationMs: durationMs ? Math.round(parseFloat(durationMs) * 1000) : undefined,
  };
}
```

**Step 3: MimoTtsProvider 占位**

`server/providers/mimo.ts` 新增同名方法，抛错误：
```typescript
async synthesizeSfx(_params: { description: string; seconds?: number; steps?: number; cfgScale?: number; sigmaShift?: number; seed?: number }): Promise<AudioResult> {
  throw new Error("当前 TTS provider (mimo) 不支持音效生成，请使用 moss-tts");
}
```
（需要导入 AudioResult 类型，检查现有 import）

**Step 4: 编译验证**

Run: `npx tsc --noEmit`
Expected: 无错误

**Step 5: 提交**

```bash
git add server/providers/moss-tts.ts server/providers/types.ts server/providers/mimo.ts
git commit -m "feat: MossTtsProvider 支持 synthesizeSfx (model=moss-sfx)"
```

---

### Task 4: SFX 生成服务函数

**Files:**
- Modify: `server/services/tts.ts`

**Step 1: 新增 synthesizeSfx**

`server/services/tts.ts` 新增：

```typescript
import { MossTtsProvider } from "../providers/moss-tts.js";

export async function synthesizeSfx(params: {
  description: string;
  seconds?: number;
  outputPath: string;
  dataDir: string;
}): Promise<void> {
  const { description, seconds, outputPath, dataDir } = params;
  const provider = await createProviderFromRequest(dataDir);
  if (!(provider instanceof MossTtsProvider) || typeof provider.synthesizeSfx !== "function") {
    throw new Error("当前 TTS provider 不支持音效生成，请配置 moss-tts provider");
  }

  const dir = path.dirname(outputPath);
  await mkdir(dir, { recursive: true });

  const result = await provider.synthesizeSfx({ description, seconds });

  const base64Match = result.audioDataUrl.match(/^data:[^;]+;base64,(.+)$/);
  if (base64Match) {
    await writeFile(outputPath, base64Match[1], "base64");
  } else {
    throw new Error("SFX 返回的音频数据格式异常，非 base64 data URL。");
  }
}
```

注意：`MossTtsProvider` 是类实例，`instanceof` 可判。但 `createProviderFromRequest` 返回 `TtsProvider`——需确认 `MossTtsProvider` 可被 `instanceof` 识别（同一个模块实例，单进程内应为 true）。

**Step 2: 编译验证**

Run: `npx tsc --noEmit`
Expected: 无错误

**Step 3: 提交**

```bash
git add server/services/tts.ts
git commit -m "feat: 新增 synthesizeSfx 服务函数 (MOSS-SoundEffect)"
```

---

### Task 5: audio 端点处理 SFX utterance

**Files:**
- Modify: `server/routes/videobook.ts:676-...` (POST /api/videobook/:id/scenes/:sceneId/audio)

**Step 1: 读取工作流能力 + enableSfx**

在 audio 端点开头（`const scene = ws.scenes[idx];` 之后）：
```typescript
const wf = getWorkflow(ws.workflowId);
```

**Step 2: 处理 sfx utterances**

在 speech 逐条生成**之后**，增加 sfx 处理块：

```typescript
const sfxUtts = (scene.utterances || []).filter(
  (u) => u.kind === "sfx" && u.description && u.description.trim()
);

if (sfxUtts.length > 0 && !wf.capabilities.hasNativeSfx) {
  if (ws.enableSfx) {
    for (const utt of sfxUtts) {
      utt.audioStatus = "generating";
      const outputPath = path.join(outputDir, `${scene.id}_${utt.id}_sfx.wav`);
      try {
        const { synthesizeSfx } = await import("../services/tts.js");
        await synthesizeSfx({
          description: utt.description!.trim(),
          seconds: 3,
          outputPath,
          dataDir,
        });
        const duration = await getAudioDuration(outputPath);
        utt.audioUrl = outputPath;
        utt.audioDuration = duration;
        utt.audioStatus = "ready";
      } catch (err) {
        utt.audioStatus = "error";
        utt.audioError = err instanceof Error ? err.message : String(err);
      }
    }
  } else {
    for (const utt of sfxUtts) {
      utt.audioStatus = "skipped";
      utt.audioUrl = undefined;
      utt.audioDuration = undefined;
    }
  }
}
```

要点：
- SFX 的 audioDuration **不计入** `scene.audioDuration`（不改变视频时长）
- `seconds: 3` 是固定默认——SFX 顺序混流在渲染时由 ffmpeg 处理，可后续优化为场景剩余时长
- `scene.audioStatus`/`scene.audioUrl` 逻辑保持只由 speech 决定

**Step 3: 编译验证**

Run: `npx tsc --noEmit`
Expected: 无错误

**Step 4: 提交**

```bash
git add server/routes/videobook.ts
git commit -m "feat: audio 端点处理 sfx utterance (enableSfx + 能力位)"
```

---

### Task 6: 工作流列表 API

**Files:**
- Modify: `server/routes/videobook.ts` (comfyui check 区域)

**Step 1: 新增 GET /api/comfyui/workflows**

在 `POST /api/comfyui/check` 附近新增：

```typescript
app.get("/api/comfyui/workflows", (_req, res, next) => {
  try {
    res.json({ workflows: listWorkflows() });
  } catch (error) { next(error); }
});
```

**Step 2: 编译验证**

Run: `npx tsc --noEmit`
Expected: 无错误

**Step 3: 提交**

```bash
git add server/routes/videobook.ts
git commit -m "feat: GET /api/comfyui/workflows 列出可用工作流"
```

---

### Task 7: 前端 videobook 设置区（workflowId + enableSfx）

**Files:**
- Modify: `src/components/videobook/VideobookConsole.tsx`

**Step 1: 新增设置 UI**

在 VideobookConsole 顶部区域（现有按钮区附近）新增工作流/音效设置：

```tsx
const [workflows, setWorkflows] = useState<{ id: string; name: string; description: string; capabilities: { hasNativeSfx: boolean } }[]>([]);

useEffect(() => {
  fetch("/api/comfyui/workflows")
    .then((r) => r.json())
    .then((d) => setWorkflows(d.workflows || []))
    .catch(() => {});
}, []);
```

渲染（放在控制台标题下）：
```tsx
<div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
  <label className="videobook-text-muted" style={{ fontSize: 12 }}>
    生成工作流:
    <select
      value={workspace.workflowId || "sulphur2"}
      onChange={(e) => onPatch({ workflowId: e.target.value })}
      className="videobook-input"
      style={{ marginLeft: 6 }}
    >
      {workflows.map((w) => (
        <option key={w.id} value={w.id}>{w.name}</option>
      ))}
    </select>
  </label>
  <label className="videobook-text-muted" style={{ fontSize: 12, display: "flex", alignItems: "center", gap: 4 }}>
    <input
      type="checkbox"
      checked={!!workspace.enableSfx}
      onChange={(e) => onPatch({ enableSfx: e.target.checked })}
    />
    生成音效 (MOSS-SFX)
  </label>
</div>
```

需确认 VideobookConsole 的 props 结构（`onPatch` 存在与否）。读文件确认实际 props，若用 `onUpdate` 则对应改。

**Step 2: 编译验证**

Run: `npx tsc --noEmit`
Expected: 无错误

**Step 3: 提交**

```bash
git add src/components/videobook/VideobookConsole.tsx
git commit -m "feat: videobook 设置区工作流选择 + 音效开关"
```

---

### Task 8: 设置面板 ComfyUI Tab 显示工作流列表

**Files:**
- Modify: `src/App.tsx` (ComfyUI Tab, ~1791 区域)

**Step 1: 显示工作流列表**

在 ComfyUI Tab 内（现有地址输入下方）加载并展示 `GET /api/comfyui/workflows`：

```tsx
{comfyuiWorkflows.length > 0 && (
  <div style={{ marginTop: 12 }}>
    <label style={{ color: "#9a937d", fontSize: 12 }}>可用工作流</label>
    <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 6 }}>
      {comfyuiWorkflows.map((w) => (
        <div key={w.id} className="videobook-card" style={{ padding: 8 }}>
          <div style={{ color: "#f2ead5", fontSize: 13 }}>{w.name}</div>
          <div style={{ color: "#9a937d", fontSize: 11 }}>{w.description}</div>
          <div style={{ color: "#9a937d", fontSize: 11 }}>
            能力: {w.capabilities.hasNativeAudio ? "自带音轨 " : ""}{w.capabilities.hasNativeSfx ? "原生音效 " : ""}{w.capabilities.acceptsDialogueAudio ? "可注入台词" : ""}
          </div>
        </div>
      ))}
    </div>
  </div>
)}
```

需在 App.tsx 加 `comfyuiWorkflows` state + useEffect 拉取。

**Step 2: 编译验证**

Run: `npx tsc --noEmit`
Expected: 无错误

**Step 3: 提交**

```bash
git add src/App.tsx
git commit -m "feat: 设置面板显示可用 ComfyUI 工作流"
```

---

### Task 9: 渲染混流验证 SFX 路径

**Files:**
- Verify: `server/routes/videobook.ts` (mixUtterancesWithVideo, ~830 区域)

**Step 1: 确认 SFX 混入**

`mixUtterancesWithVideo` 已把 sfx utterance（有 audioUrl）按顺次 adelay 混入。现在 sfx 可由后端生成（audioUrl 指向 `_sfx.wav` 文件），无需改渲染逻辑。手动确认：
- sfx 的 `audioUrl` 是文件系统路径 → 渲染时 `mixUtterancesWithVideo` 的 `utterances.filter(u => u.audioUrl)` 会包含它 ✓
- SFX 顺序播放（cumulative offset 基于 audioDuration）✓

**Step 2: 编译验证**

Run: `npx tsc --noEmit`
Expected: 无错误

**Step 3: 无需代码修改，无提交**

（若发现 bug 则修）

---

### Task 10: 全量构建验证

**Step 1: 构建**

Run: `npx tsc -b && npx vite build`
Expected: 都通过

**Step 2: 手动测试清单**

- [ ] 创建 videobook workspace，默认 workflowId=sulphur2, enableSfx=false
- [ ] 切换到 enableSfx=true，场景含 sfx utterance（description 如 "门吱呀打开"）
- [ ] 生成音频：sfx utterance 状态变 ready，audioUrl 为 `_sfx.wav`
- [ ] 渲染视频：BGM ducking + 台词 + 音效混流正确
- [ ] 设置面板 ComfyUI Tab 显示工作流列表
- [ ] workspace 设置区工作流下拉可切换

**Step 3: 无提交**
