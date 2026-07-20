# 提示词管理功能移植计划

## 目标

将 ai-novel 项目的提示词管理功能移植到当前项目，并扩展覆盖有声书相关的提示词。实现统一的提示词管理入口，支持查看、编辑、新增、删除、恢复默认。

## 架构设计

### 存储方案

**全局存储**在 `data/settings.json` 中新增 `prompts` 字段：

```json
{
  "apiKey": "...",
  "apiEndpoint": "...",
  "llm": { "baseUrl": "...", "apiKey": "...", "modelName": "..." },
  "prompts": [
    { "id": "custom-1", "category": "inspiration", "name": "我的灵感模板", "content": "..." },
    { "id": "custom-2", "category": "audiobook-character-analysis", "name": "自定义角色分析", "content": "..." }
  ]
}
```

理由：提示词是全局配置，不属于某个特定项目。所有小说工作区和有声书工作区共享同一套提示词配置。

### 提示词类别

扩展 `PromptTemplateCategory` 类型，新增有声书类别：

**小说类别（已有）：**
- `inspiration` — 灵感生成
- `character` — 角色设计
- `outline` — 大纲生成
- `chapter` — 章节规划
- `writing` — 正文写作
- `edit` — 文本编辑
- `summary` — 摘要提取

**有声书类别（新增）：**
- `audiobook-character-analysis` — 有声书角色分析
- `audiobook-voice-description-optimize` — 角色音色描述优化
- `audiobook-voice-sample` — 试听台词生成
- `audiobook-segmentation` — 文本切分
- `audiobook-annotation` — 情感标注
- `voice-style-optimize` — 语音风格优化
- `voice-design-optimize` — 音色设计优化
- `audiobook-smart-workspace` — 智能画板规划

## 修改文件清单

### 1. `src/types/novel.ts` — 扩展类型

- 扩展 `PromptTemplateCategory` 联合类型，添加 8 个有声书类别
- 在 `NovelProject` 中**不**添加 prompts 字段（全局存储，不属于项目）

### 2. `src/components/novel/SharedComponents.tsx` — 扩展默认模板

- 在 `DEFAULT_TEMPLATES` 数组中添加有声书相关的默认提示词模板
- 每个有声书类别至少 1 个默认模板
- 保留现有的 15 个小说模板不变

### 3. `server/index.ts` — 服务端提示词管理

**新增端点：**
- `GET /api/prompts` — 返回自定义提示词列表
- `PUT /api/prompts` — 保存自定义提示词列表
- `POST /api/prompts/reset` — 恢复默认提示词

**修改现有端点：** 在以下 8 个使用硬编码提示词的位置，改为从 settings.json 读取自定义提示词（找不到则用默认值）：
- `/api/voice-style/optimize` — 语音风格优化
- `/api/voice-design/optimize` — 音色设计优化
- `/api/audiobook/:id/characters/analyze` — 角色分析
- `optimizeAudiobookCharacterVoiceDescription()` — 音色描述优化
- `generateAudiobookCharacterVoiceSampleText()` — 试听台词
- `segmentAudiobookTextWithLLM()` — 文本切分
- `annotateText()` 在 SegmentParser.ts 中（前端，不改服务端）
- `buildSmartWorkspacePrompt()` / `buildSmartVoiceDesignWorkspacePrompt()` — 智能画板

### 4. `src/components/novel/novelPrompts.ts` — 保留为默认值

保留现有导出不变，作为硬编码的默认回退值。

### 5. 新增 `src/components/PromptManager.tsx` — 提示词管理 UI 组件

这是核心 UI 组件，参照 ai-novel 的 `PromptTemplatesPanel.tsx` 设计：

**功能：**
- 按类别分组显示所有提示词模板
- 每个模板显示：名称（可编辑）、类别（可编辑）、内容（可编辑 textarea）
- 内置模板显示"默认"标记，不允许删除
- 自定义模板支持删除
- "新增模板"按钮
- "恢复默认"按钮（重置所有自定义修改）
- 分类筛选（小说 / 有声书 / 全部）
- 占位符提示（显示当前类别可用的变量）

**Props：**
```ts
interface PromptManagerProps {
  prompts: PromptTemplate[];
  onChange: (prompts: PromptTemplate[]) => void;
}
```

### 6. `src/App.tsx` — 集成提示词管理

**状态：**
- 新增 `customPrompts` state，类型 `PromptTemplate[]`
- 从 localStorage 初始化，加载后从服务器同步

**设置弹窗：**
- 新增第三个 tab "提示词管理"
- 在该 tab 中渲染 `<PromptManager />`

**服务端同步：**
- 应用启动时 `GET /api/prompts` 加载自定义提示词
- 保存设置时 `PUT /api/prompts` 持久化

**小说步骤组件集成：**
- 将 `customPrompts` 传递给各步骤组件
- 各步骤组件合并 `customPrompts` + `DEFAULT_TEMPLATES` 后传递给 `PromptTemplateSelector`
- `StepWriting.tsx` 的 `handleAIEdit`、`handleExtractSummary`、`handleContinueWriting` 等函数从合并后的模板中查找对应类别的提示词
- `StepChapters.tsx` 的章节续写同理

### 7. `src/components/novel/SegmentParser.ts` — 支持自定义提示词

- `annotateText()` 接受可选的 `customPrompt` 参数
- 调用方传入管理后的提示词

## 实施顺序

1. **类型扩展** — `src/types/novel.ts`
2. **默认模板扩展** — `SharedComponents.tsx` 添加有声书默认模板
3. **服务端 API** — `server/index.ts` 新增提示词 CRUD 端点 + 修改现有端点使用可配置提示词
4. **UI 组件** — 新建 `PromptManager.tsx`
5. **App 集成** — `App.tsx` 添加状态、tab、同步逻辑
6. **步骤组件集成** — 修改各 Step 组件使用管理后的提示词
7. **SegmentParser 集成** — 支持自定义提示词参数

## 变量占位符参考

| 类别 | 可用变量 |
|------|----------|
| inspiration | `{inspiration}` |
| character | `{title}`, `{intro}` |
| outline | `{title}`, `{intro}`, `{characters}` |
| chapter | `{title}`, `{outline}`, `{characters}` |
| writing | `{wordCount}`, `{chapterTitle}`, `{summary}`, `{outline}`, `{characters}`, `{previousChapterEnding}`, `{additionalContext}` |
| edit | `{content}` |
| summary | `{chapterTitle}`, `{content}` |
| audiobook-character-analysis | `{characterHints}`, `{novelText}` |
| audiobook-voice-description-optimize | `{name}`, `{gender}`, `{age}`, `{personality}`, `{voiceTraits}`, `{voiceDescription}` |
| audiobook-voice-sample | `{name}`, `{gender}`, `{age}`, `{personality}`, `{voiceDescription}`, `{voiceTraits}`, `{context}` |
| audiobook-segmentation | `{novelText}` |
| audiobook-annotation | `{characterList}`, `{text}` |
| voice-style-optimize | `{style}` |
| voice-design-optimize | `{voiceDescription}` |
| audiobook-smart-workspace | `{sceneDescription}`, `{scriptSegments}` |
