# 漫剧台词/音频 Pipeline 设计

## 背景

漫剧（videobook）当前音频系统过于简陋——每个场景只支持一个整段 TTS（用 `novelText || scenePrompt` 作为文本）。没有分镜脚本的概念，缺少台词、旁白、音效的区分和独立控制。

另外，配置面板缺少 ComfyUI 全局设置（当前 comfyuiUrl 存储在 per-workspace 级别）。

## 要解决的问题

1. 漫剧需要分镜脚本（多句台词/旁白/音效），而非整段朗读
2. 音频应在视频之前生成，音频总时长驱动视频时长
3. 本地 TTS 模型需要在使用后卸载以释放显存供 ComfyUI 使用
4. BGM 由 ComfyUI Sulphur 模型在视频生成时内嵌（非事先生成）
5. ComfyUI 应作为全局配置，而非 per-workspace 字段
6. 提示词管理补充 AI 台词生成相关的模板

## 设计

### 1. 全局配置扩展（ComfyUI Tab）

设置面板新增第 4 个 Tab「ComfyUI」。

**后端：**
- 新增 `GET/PUT /api/comfyui/settings`，读写 `data/settings.json` 的 `{ comfyui: { url: string } }`
- 新建 videobook workspace 时从全局设置读取 `comfyuiUrl`（不再是硬编码 `http://127.0.0.1:8188`）
- 已有 workspace 的 `comfyuiUrl` 保留作为 per-workspace override

**前端：**
- 设置面板 Tab: TTS / LLM / ComfyUI / 提示词
- ComfyUI Tab: URL 输入框 + 「测试连接」按钮（调用已有 `POST /api/comfyui/check`）
- 提示：保存后新建漫剧工作区将默认使用此地址

### 2. Utterance（脚本行）类型

在 `VideobookScene` 上新增 `utterances` 字段：

```typescript
export type VideobookUtteranceKind = "dialogue" | "voiceover" | "sfx";

export interface VideobookUtterance {
  id: string;
  kind: VideobookUtteranceKind;
  characterId?: string;        // dialogue/voiceover 使用哪个角色的声音
  text?: string;               // 台词/旁白文本（TTS 输入）
  emotion?: string;            // TTS 情绪提示
  description?: string;        // SFX 描述（"门吱呀打开"）
  // ---- runtime 生成后填充 ----
  audioUrl?: string;           // 生成的音频文件路径
  audioDuration?: number;      // 实际音频时长（秒）
  audioStatus: "pending" | "generating" | "ready" | "error" | "skipped";
}
```

场景总时长 = `utterances` 中 dialogue + voiceover 的 `audioDuration` 之和
（SFX 不计入场景总时长，但作为独立音轨在渲染时混入）
无台词场景兜底时长：4-6 秒

### 3. Pipeline 步骤重排

| 步骤 | 组件 | 说明 |
|------|------|------|
| 0 导入 | StepImport | 导入小说/文本 |
| 1 场景 | StepScenes | 场景分割 + **台词编写（Utterances）** |
| 2 角色 | StepCharacters | 角色管理 + 声音配置（voiceSource/voiceDescription/voiceClone） |
| 3 图片 | StepImages | ComfyUI T2I 生成首帧图 |
| 4 音频 | StepAudio | **TTS 逐条生成 utterance 音频**，记录每条时长 |
| 5 视频 | StepVideo | ComfyUI I2V + Sulphur BGM，`targetDuration` = 音频总时长 |
| 6 合成 | StepRender | 混流：视频音轨 + TTS 台词 + SFX |

步骤顺序变化：旧 `Scenes → Characters → Images → Compose → Video → Audio → Render` 改为：
`Scenes → Characters → Images → Audio(TTS) → Video(含BGM) → Render`

### 4. 台词编辑器 UI（StepScenes 内展开每场景）

每条 utterance 的可编辑字段：
- dialogue: 角色（下拉选 VideobookCharacter）、文本、情绪
- voiceover: 文本、情绪
- sfx: 描述文本

AI 辅助生成：
- `POST /api/videobook/:id/scenes/:sceneId/ai-script` — 单场景台词生成
- `POST /api/videobook/:id/scenes/ai-split-and-script` — 从小说文本一次性分场景+生成台词
- LLM 根据 scenePrompt + 角色列表 + 小说原文，推理台词文本和音效描述

### 5. TTS 生成改造（StepAudio）

从「每场景一段 TTS」改为「每条 utterance 独立 TTS」：

```
API: POST /api/videobook/:id/scenes/:sceneId/tts
Body: { utteranceId: string }
流程:
  1. 查找 utterance，读取 text + characterId
  2. 从 character 获取 voiceConfig（voiceSource/voiceDescription/referenceAudioUrl）
  3. 调用 TTS API 生成音频
  4. 记录 audioDuration 回写到 utterance
  5. 更新场景 audioDuration = sum(utterances[].audioDuration)
```

SFX utterance 生成（Moss-TTS sound effect 模式）：
```
API: POST /api/videobook/:id/scenes/:sceneId/sfx
Body: { utteranceId: string }
流程:
  1. 读取 description → 构造 SFX prompt
  2. 调用 Moss-TTS（音效模式）
  3. 记录 audioDuration
  4. **不合并到 dialogue 音频**，渲染时由程序混流
```

### 6. 显存管理

音频生成步骤完成后，如果使用了本地 TTS 模型：
- 调用 ComfyUI API `POST /api/videobook/:id/unload-models`（或直接 ComfyUI API `/api/queue/unload`）
- 确保模型卸载后再进入视频生成步骤

### 7. 视频生成（StepVideo）

现有代码已支持 `targetDuration`：
```typescript
// server/routes/videobook.ts:543
targetDuration: ws.scenes[idx].audioDuration || undefined,
```

改造后读取 `scene.audioDuration`（=`utterances` 中 dialogue+voiceover 的 audioDuration 之和）：
- 有台词：场景时长 = 台词音频总时长
- 无台词：默认 4-6 秒

ComfyUI Sulphur 模型生成视频时自动嵌入 BGM。

### 8. 混流渲染（StepRender）

每场景最终输出处理：

```
输入:
  ├── scene_video.mp4（ComfyUI 输出，含 Sulphur BGM 音轨）
  ├── dialogue_*.wav（N 条 TTS 台词音频）
  ├── sfx_*.wav（音效，可选）

处理（ffmpeg）:
  1. 从视频提取 BGM 音轨
  2. 按 utterance 顺序排列音频时间线
  3. dialogue/SFX 播放时段降低 BGM 音量（ducking）
  4. 混流 → 替换视频音轨

输出: final_scene.mp4
```

### 9. 提示词管理补充

新增加 `videobook-ai-script` 和 `videobook-ai-voiceover` 两类提示词模板：

```typescript
// 新增 VideobookPromptCategory 值
"videobook-ai-script"       // AI 台词生成
"videobook-ai-voiceover"    // AI 旁白生成

// 新增默认模板存于 SharedComponents.tsx 的 DEFAULT_TEMPLATES
```

## 实施步骤

1. 类型定义：新增 `VideobookUtterance` / `VideobookUtteranceKind`，`VideobookScene.utterances`
2. 全局配置：`/api/comfyui/settings` 端点 + 前端设置 Tab
3. 场景台词编辑器：StepScenes 新增 utterance 编辑区域
4. AI 台词生成：`/api/videobook/:id/scenes/:sceneId/ai-script` + LLM 提示词
5. TTS 改造：StepAudio + `/api/videobook/:id/scenes/:sceneId/tts` 支持逐条生成
6. 显存管理：TTS 完成后自动卸载模型
7. 视频改造：StepVideo 读取 `scene.audioDuration`（来自 utterances 累加）
8. StepConsole 步骤和 pipeline 重排（Audio 移到 Video 之前）
9. Render 混流：ffmpeg 叠加台词+BGM ducking
10. 提示词管理新增 `videobook-ai-script` / `videobook-ai-voiceover` 类别

## 现有提示词类别（已有，无需新增）

```
videobook-scene-split       ✓
videobook-scene-description ✓
videobook-t2i-prompt        ✓
videobook-i2v-prompt        ✓
videobook-character-design  ✓
videobook-costume-design    ✓
videobook-content-layer     ✓
videobook-novel-parse       ✓
videobook-scene-emotion     ✓
videobook-panel-composition ✓
```
