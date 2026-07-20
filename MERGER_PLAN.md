# 铸光创作工作站 — 合并开发计划

> 将 ai-novel（小说创作）与铸光音频工作站（有声书生成）合并为一站式 AI 创作平台
> 从灵感构思到有声书的完整工作流

---

## 实施状态

**Phase 1-4 已完成** ✅ (2026-06-19)

- ✅ 类型定义 `src/types/novel.ts`
- ✅ 后端扩展：novel workspace CRUD + 导出 API + LLM 代理
- ✅ 小说创作 UI 组件（6个步骤 + NovelConsole 主控台）
- ✅ App.tsx 集成（路由、侧边栏、新建对话框）
- ✅ 数据桥接（小说→有声书导出）
- ✅ CSS 样式
- ✅ TypeScript 编译通过，生产构建成功

### 视频超前设计（已嵌入数据模型）

在 `NovelSegment` 中预留了视频生成相关字段：
- `sceneDescription` — 场景描述
- `locationId` — 关联地点ID
- `cameraDirection` — 镜头指示

在 `NovelCharacter` 中保留了外观描述字段：
- `appearance` — 外貌描述
- `distinctiveFeatures` — 标志性特征

这些字段当前不影响任何功能，但为未来视频生成模块提供了数据基础。

---

## 一、合并总览

### 1.1 主项目

以 **铸光音频工作站** (`mimo-tts-studio`) 为主项目。

**理由：**
- 已有完整的有声书 pipeline（角色分析 → 标注 → 批量生成）
- Express 后端可直接扩展 API
- Electron 桌面应用框架完备
- React Flow 可视化节点编辑器保留

### 1.2 合并策略

将 ai-novel 的**小说创作功能**作为新模块迁入，同时在写作阶段嵌入**有声书元数据采集**，使小说完成后可一键生成有声书，跳过所有 AI 分析步骤。

### 1.3 核心创新：写作即标注

```
传统流程（两项目简单拼接）：
  写小说 → 输出纯文本 → 重新AI分析角色 → 重新AI标注情感 → TTS生成
                        ~~~~~~~~ 浪费token，容易出错 ~~~~~~~~

优化流程（深度整合）：
  写小说(带元数据) → 结构化数据直接传入 → 跳过AI分析 → 直接TTS生成
                    ~~~~~~~~ 省token，零误差 ~~~~~~~~
```

---

## 二、合并后产品架构

```
┌──────────────────────────────────────────────────────────────┐
│                    铸光创作工作站 v2.0                          │
│                                                              │
│  ┌─ 侧边栏导航 ─────────────────────────────────────────────┐│
│  │                                                          ││
│  │  📚 我的项目                                              ││
│  │  ├── 📖 项目A（小说）                                     ││
│  │  ├── 🎧 项目B（有声书）                                   ││
│  │  └── 🎨 项目C（画板）                                     ││
│  │                                                          ││
│  │  ───── 创作流程（小说项目专属）─────                        ││
│  │  💡 Step 0  灵感构思                                      ││
│  │  🌍 Step 1  世界观构建                                    ││
│  │  👥 Step 2  角色创建 ← 绑定音色配置                        ││
│  │  📋 Step 3  大纲生成                                      ││
│  │  📑 Step 4  章节大纲                                      ││
│  │  📝 Step 5  写作编辑器 ← 自动标注说话人+情感               ││
│  │       │                                                  ││
│  │       ↓ 一键导出到有声书                                   ││
│  │                                                          ││
│  │  ───── 有声书流程 ─────                                   ││
│  │  🎭 Phase 1  角色音色（自动接收预配置）                     ││
│  │  🏷️ Phase 2  情感标注（自动接收预标注）                     ││
│  │  🎙️ Phase 3  批量生成                                     ││
│  │                                                          ││
│  │  ───── 工具 ─────                                         ││
│  │  🎨 画板模式（React Flow 节点编辑器，原有）                 ││
│  │  ⚙️ 设置                                                 ││
│  └──────────────────────────────────────────────────────────┘│
└──────────────────────────────────────────────────────────────┘
```

---

## 三、数据模型设计

### 3.1 新增类型定义

在现有类型基础上，扩展以下类型：

```typescript
// ============================================================
// 小说创作项目类型（从 ai-novel 迁移，精简版）
// ============================================================

/** 小说角色（扩展版，增加音色配置） */
interface NovelCharacter {
  // ---- 基础信息（从 ai-novel Character 迁移） ----
  id: string;
  name: string;
  gender: string;
  age: string;
  role: string;              // 主角、反派、配角、旁白等
  personality: string;
  background: string;
  appearance: string;
  motivation: string;
  characterArc: string;

  // ---- 有声书音色配置（新增，核心桥接字段） ----
  voiceConfig?: CharacterVoiceConfig;
}

/** 角色音色配置 */
interface CharacterVoiceConfig {
  /** 音色模式：design=文字描述生成，clone=参考音频克隆 */
  mode: 'design' | 'clone';

  /** 音色设计描述（mode='design' 时使用） */
  /** 例："低沉磁性的中年男声，带有沧桑感" */
  voiceDescription?: string;

  /** 参考音频（mode='clone' 时使用，base64 data URL） */
  referenceAudio?: string;

  /** 已生成的音色样本（base64 data URL，可试听） */
  voiceSample?: string;

  /** 默认说话风格 */
  /** 例："沉稳有力，语速中等，在回忆时放慢节奏" */
  defaultStyle?: string;

  /** 默认情感标签 */
  defaultTags?: string[];
}

/** 旁白风格配置 */
interface NarratorStyle {
  /** 旁白音色模式 */
  mode: 'design' | 'clone';

  /** 旁白音色描述 */
  voiceDescription?: string;

  /** 旁白参考音频 */
  referenceAudio?: string;

  /** 旁白音色样本 */
  voiceSample?: string;

  /** 旁白默认风格 */
  defaultStyle?: string;

  /** 旁白默认标签 */
  defaultTags?: string[];
}

/** 结构化语段（写作时自动生成，直接传入有声书 pipeline） */
interface NovelSegment {
  /** 语段ID */
  id: string;

  /** 类型：旁白 or 对话 */
  type: 'narration' | 'dialogue';

  /** 说话人：角色名 或 "旁白" */
  speaker: string;

  /** 关联角色ID（对话类型时指向 NovelCharacter.id） */
  characterId?: string;

  /** 文本内容 */
  text: string;

  /** 情感标注（写作时自动或手动生成） */
  /** 例："坚定"、"悲伤"、"愤怒" */
  emotion?: string;

  /** 语气风格描述（可选，更细粒度） */
  /** 例："语速慢，音量低，带着颤抖" */
  style?: string;

  /** 音频标签 */
  tags?: string[];

  /** 所属章节ID */
  chapterId: string;

  /** 在章节中的顺序 */
  order: number;
}

/** 小说项目（合并后的核心数据模型） */
interface NovelProject {
  id: string;
  title: string;
  type: 'novel';             // 区分于 'board' 和 'audiobook'

  // ---- 创作数据（从 ai-novel 迁移） ----
  inspiration: string;        // 灵感构思
  intro: string;              // 简介/梗概
  characters: NovelCharacter[];
  outline: string;            // 大纲
  chapters: NovelChapter[];

  // ---- 世界观（可选，精简版） ----
  worldSetting?: {
    era: string;              // 时代背景
    mood: string;             // 整体基调
    atmosphere: string;       // 环境氛围
    description: string;      // 详细描述
  };

  // ---- 有声书元数据（核心桥接数据） ----
  narratorStyle?: NarratorStyle;   // 旁白风格
  segments?: NovelSegment[];       // 结构化语段（写作时自动生成）

  // ---- 元数据 ----
  createdAt: string;
  updatedAt: string;
}

/** 小说章节 */
interface NovelChapter {
  id: string;
  title: string;
  summary: string;            // 章节摘要
  content: string;            // 正文内容
  contentSummary?: string;    // 正文摘要（AI提取）
  order: number;

  /** 该章节的结构化语段（写作时自动生成） */
  segments?: NovelSegment[];
}
```

### 3.2 现有类型扩展

在铸光工作站现有的 workspace 类型中，新增 `novel` 类型：

```typescript
// 扩展 workspace 类型联合
type WorkspaceType = 'board' | 'audiobook' | 'novel';

// novel workspace 的存储格式
type StoredNovelWorkspace = {
  id: string;
  type: 'novel';
  name: string;
  novelProject: NovelProject;  // 完整的小说项目数据
  createdAt: string;
  updatedAt: string;
};
```

### 3.3 数据桥接：小说 → 有声书

```typescript
/** 小说导出到有声书的数据格式 */
interface NovelToAudiobookExport {
  /** 小说元信息 */
  metadata: {
    title: string;
    genre?: string;
    totalChapters: number;
  };

  /** 角色列表（已绑定音色配置） */
  characters: NovelCharacter[];

  /** 旁白风格 */
  narratorStyle: NarratorStyle;

  /** 按章节组织的结构化语段 */
  chapters: {
    id: string;
    title: string;
    segments: NovelSegment[];
  }[];
}
```

---

## 四、写作阶段的元数据采集设计

### 4.1 角色创建时绑定音色

在角色创建组件中，新增"音色配置"区块：

```
┌─ 角色编辑面板 ──────────────────────────────────────┐
│                                                     │
│  姓名：林风        性别：男    年龄：18              │
│  角色：主角        身份：修仙弟子                     │
│  性格：坚毅果敢，内心善良                            │
│  背景：孤儿，被师父收养...                           │
│                                                     │
│  ───── 音色配置 ─────  （新增区块）                  │
│                                                     │
│  ○ 音色设计  ● 音色克隆                             │
│                                                     │
│  [音色设计模式]                                      │
│  音色描述：________________________________         │
│  "低沉磁性的青年男声，带着坚毅感"                    │
│  [AI优化] [生成试听样本]                             │
│                                                     │
│  [音色克隆模式]                                      │
│  [🎤 录制参考音频] [📁 上传参考音频]                 │
│  ▶ ━━━━━━━━━━━━━━━━━ 0:05/0:15                     │
│                                                     │
│  默认风格：________________________________         │
│  "沉稳有力，语速中等"                                │
│                                                     │
│  默认标签：[沉稳] [坚毅] [+添加]                     │
│                                                     │
└─────────────────────────────────────────────────────┘
```

**实现要点：**
- 角色创建表单底部新增"音色配置"区块
- 支持两种模式切换：音色设计（文字描述）/ 音色克隆（参考音频）
- "AI优化"按钮：调用 LLM 优化音色描述文字
- "生成试听样本"按钮：调用 `/api/tts/voicedesign` 生成试听
- 录制/上传参考音频：复用铸光工作站已有的 `ReferenceAudioNode` 录制逻辑
- 音色配置保存在 `NovelCharacter.voiceConfig` 中

### 4.2 写作时自动标注说话人

在写作编辑器中，AI 生成章节时自动添加 `[角色名]` 标记：

**方案：增强 AI 写作 prompt**

在写作 AI 的 system prompt 中，追加标注指令：

```
你是一位专业的小说创作者。在生成小说内容时，请严格遵守以下格式规范：

1. 旁白段落以 [旁白] 开头
2. 对话段落以 [角色名] 开头，角色名必须与提供的角色列表一致
3. 每个语段独立成行，语段之间用空行分隔
4. 可在角色名后添加情感标注：[角色名|情感]
5. 示例：

[旁白] 林风站在山崖边，望着远方的云海。
[林风|坚定] "师父，我决定了。"
[旁白] 老人转过身，目光复杂地看着他。
[玄清子|凝重] "你确定？这一去，便再无回头之路。"

角色列表：林风（主角）、玄清子（师父）、...
```

**方案：手动标注支持**

在写作编辑器工具栏中，添加"插入说话人标记"按钮：
- 点击后弹出角色列表下拉框
- 选择角色后在光标位置插入 `[角色名]`
- 支持快捷键（如 `Ctrl+Shift+S`）

**方案：后处理自动识别**

对于已有的纯文本小说（不含标记），提供"自动标注"功能：
- 调用 LLM 分析文本，自动添加 `[角色名]` 和 `[旁白]` 标记
- 这个功能在"导出到有声书"时作为可选步骤

### 4.3 情感标注前置

**方案 A：AI 生成时同时输出情感（推荐）**

修改写作 AI prompt，要求每次生成时同时输出情感标注：

```
[旁白|描写] 林风站在山崖边，望着远方的云海。
[林风|坚定|语速慢] "师父，我决定了。"
[旁白|过渡] 老人转过身，目光复杂地看着他。
[玄清子|凝重|停顿长] "你确定？这一去，便再无回头之路。"
```

**方案 B：一键情感标注**

在写作编辑器中添加"AI标注情感"按钮：
- 选中一段文本 → 点击按钮 → AI 分析并添加情感标注
- 批量标注整章内容

### 4.4 旁白风格从世界观自动生成

当用户在 Step 1 构建世界观后，自动生成旁白风格建议：

```typescript
function generateNarratorStyleSuggestion(worldSetting: WorldSetting): NarratorStyle {
  // 根据世界观自动生成旁白风格
  return {
    mode: 'design',
    voiceDescription: `沉稳浑厚的中年男声，${worldSetting.mood === '苍凉' ? '带有苍凉感' : ''}`,
    defaultStyle: `语速中等偏慢，在场景描写时放慢节奏，营造${worldSetting.atmosphere}氛围`,
    defaultTags: worldSetting.mood === '苍凉' ? ['沉稳', '苍凉'] : ['沉稳', '中性']
  };
}
```

用户可以在此基础上微调。

---

## 五、有声书 Pipeline 增强

### 5.1 接收小说结构化数据

当用户点击"生成有声书"时，系统：

1. **解析小说数据** → 提取 `NovelProject` 中的角色、旁白风格、章节语段
2. **跳过 Phase 1 的 AI 分析** → 角色音色已预配置，直接导入
3. **跳过 Phase 2 的 AI 标注** → 语段已预标注，直接导入
4. **直接进入 Phase 3** → 批量 TTS 生成

```typescript
// API: POST /api/audiobook/from-novel
// 从小说项目直接创建有声书工作区
async function createAudiobookFromNovel(novelProject: NovelProject): Promise<string> {
  // 1. 创建有声书工作区
  const workspace = createAudiobookWorkspace(novelProject.title);

  // 2. 导入角色（已绑定音色）
  for (const char of novelProject.characters) {
    if (char.voiceConfig) {
      await importCharacterWithVoice(workspace.id, char);
    }
  }

  // 3. 导入旁白音色
  if (novelProject.narratorStyle) {
    await setNarratorVoice(workspace.id, novelProject.narratorStyle);
  }

  // 4. 按章节导入语段（已标注）
  for (const chapter of novelProject.chapters) {
    const segments = chapter.segments || novelProject.segments?.filter(s => s.chapterId === chapter.id) || [];
    await importChapterWithSegments(workspace.id, chapter, segments);
  }

  // 5. 跳转到有声书工作区，直接进入 Phase 3
  return workspace.id;
}
```

### 5.2 兼容模式：无元数据的小说

对于没有预标注的小说（纯文本），保留原有的 AI 分析流程：

```typescript
// 检查是否有预标注数据
if (novelProject.segments && novelProject.segments.length > 0) {
  // 快速模式：跳过AI分析，直接导入
  await createAudiobookFromNovel(novelProject);
} else {
  // 兼容模式：走原有AI分析流程
  await createAudiobookWithAIAnalysis(novelProject.chapters.map(c => c.content).join('\n'));
}
```

---

## 六、项目结构规划

合并后的目录结构：

```
mimo-tts-studio/
├── src/
│   ├── App.tsx                    # 主入口（重构为路由系统）
│   ├── main.tsx                   # React 入口
│   ├── styles.css                 # 全局样式
│   │
│   ├── types/                     # 类型定义（新增目录）
│   │   ├── index.ts               # 统一导出
│   │   ├── novel.ts               # 小说创作类型
│   │   ├── audiobook.ts           # 有声书类型
│   │   ├── board.ts               # 画板类型
│   │   └── shared.ts              # 共享类型
│   │
│   ├── components/                # 共享组件（新增目录）
│   │   ├── Layout.tsx             # 主布局框架
│   │   ├── Sidebar.tsx            # 侧边栏导航
│   │   ├── TopBar.tsx             # 顶部工具栏
│   │   └── common/                # 通用组件
│   │
│   ├── features/                  # 功能模块（新增目录）
│   │   ├── novel/                 # 小说创作模块（从 ai-novel 迁移）
│   │   │   ├── inspiration/       # Step 0: 灵感构思
│   │   │   ├── world/             # Step 1: 世界观构建
│   │   │   ├── characters/        # Step 2: 角色创建（含音色配置）
│   │   │   ├── outline/           # Step 3: 大纲生成
│   │   │   ├── chapters/          # Step 4: 章节大纲
│   │   │   ├── writing/           # Step 5: 写作编辑器（含自动标注）
│   │   │   └── export/            # 导出到有声书
│   │   │
│   │   ├── audiobook/             # 有声书模块（原有，增强）
│   │   │   ├── AudiobookConsole.tsx   # 原有主组件
│   │   │   ├── CharacterPanel.tsx     # 角色管理（增强：接收预配置）
│   │   │   ├── AnnotationPanel.tsx    # 标注管理（增强：接收预标注）
│   │   │   ├── GenerationPanel.tsx    # 生成管理
│   │   │   └── importFromNovel.ts     # 从小说导入（新增）
│   │   │
│   │   └── board/                 # 画板模块（原有，不动）
│   │       └── (现有 React Flow 代码)
│   │
│   ├── services/                  # 服务层（新增目录）
│   │   ├── ai.ts                  # AI 调用服务（统一接口）
│   │   ├── storage.ts             # 存储服务
│   │   └── export.ts              # 导出服务
│   │
│   └── prompts/                   # Prompt 模板（新增目录）
│       ├── writing.ts             # 写作 prompt（含标注指令）
│       ├── character.ts           # 角色分析 prompt
│       ├── voiceDesign.ts         # 音色描述 prompt
│       └── annotation.ts          # 情感标注 prompt
│
├── server/
│   └── index.ts                   # Express 后端（扩展小说相关 API）
│
├── electron/
│   └── main.cjs                   # Electron 主进程（不变）
│
├── data/
│   ├── settings.json
│   └── workspaces/
│       ├── index.json
│       ├── novel-*.json           # 小说项目工作区
│       ├── book-*.json            # 有声书工作区
│       └── board-*.json           # 画板工作区
│
└── docs/
    └── MERGER_PLAN.md             # 本文件
```

---

## 七、分阶段开发计划

### Phase 1：基础架构搭建（预计 2-3 天）

**目标：** 建立多模块路由框架，为小说创作模块腾出空间。

| 任务 | 说明 | 文件 |
|------|------|------|
| 1.1 定义新类型 | 创建 `src/types/novel.ts`，定义 `NovelCharacter`, `NovelChapter`, `NovelSegment`, `NovelProject`, `CharacterVoiceConfig`, `NarratorStyle` 等类型 | `src/types/novel.ts` |
| 1.2 重构 App.tsx 路由 | 将现有的单组件 App 重构为基于 workspace 类型的路由系统：novel → 创作流程，audiobook → 有声书流程，board → 画板 | `src/App.tsx` |
| 1.3 创建 Layout 组件 | 提取侧边栏、顶栏为独立组件，支持根据 workspace 类型切换导航内容 | `src/components/Layout.tsx`, `Sidebar.tsx` |
| 1.4 扩展 workspace CRUD | 后端支持 `type: 'novel'` 的工作区创建、读取、更新 | `server/index.ts` |
| 1.5 统一 AI 服务 | 创建 `src/services/ai.ts`，封装 LLM 调用（支持 OpenAI 兼容格式），替代 ai-novel 的 `AIService` | `src/services/ai.ts` |

**验收标准：**
- 可以创建 `type: 'novel'` 的工作区
- 侧边栏根据工作区类型显示不同导航
- AI 服务可正常调用 LLM

---

### Phase 2：小说创作模块迁移（预计 4-5 天）

**目标：** 将 ai-novel 的核心创作步骤迁移为独立组件。

| 任务 | 说明 | 依赖 |
|------|------|------|
| 2.1 迁移灵感构思 | 从 ai-novel `StepInspiration` 提取核心逻辑，适配新的 AI 服务和存储层 | Phase 1 |
| 2.2 迁移世界观构建 | 精简版世界观（era/mood/atmosphere/description），去掉复杂的魔法体系、科技水平等（保留扩展能力） | Phase 1 |
| 2.3 迁移角色创建 + 音色配置 | 迁移角色表单，新增"音色配置"区块（设计/克隆切换、描述输入、参考音频上传、试听生成） | Phase 1, 2.2 |
| 2.4 迁移大纲生成 | 适配 AI 服务，简化 prompt 模板 | Phase 1 |
| 2.5 迁移章节大纲 | 适配 AI 服务 | 2.4 |
| 2.6 迁移写作编辑器 + 自动标注 | 核心迁移：适配 AI 服务，增强 prompt 添加 `[角色名]` 标注指令，添加"插入说话人标记"按钮 | 2.3, 2.5 |
| 2.7 旁白风格自动生成 | 根据世界观自动生成旁白风格建议，用户可微调 | 2.2, 2.3 |

**验收标准：**
- 可以完成从灵感→世界观→角色→大纲→章节→写作的完整流程
- 角色创建时可以绑定音色配置
- 写作时 AI 自动生成 `[角色名]` 标记
- 旁白风格可从世界观自动生成

---

### Phase 3：数据桥接（预计 2-3 天）

**目标：** 实现小说 → 有声书的无缝衔接。

| 任务 | 说明 | 依赖 |
|------|------|------|
| 3.1 实现语段解析器 | 解析写作内容中的 `[角色名]`、`[角色名|情感]` 标记，生成 `NovelSegment[]` | Phase 2 |
| 3.2 实现导出功能 | 创建 `POST /api/audiobook/from-novel` API，将小说数据转换为有声书工作区 | 3.1, Phase 1 |
| 3.3 增强有声书 Phase 1 | 支持从导入的角色数据直接创建角色（跳过 AI 分析），音色配置直接应用 | 3.2 |
| 3.4 增强有声书 Phase 2 | 支持从导入的预标注语段直接创建标注（跳过 AI 标注） | 3.2 |
| 3.5 UI："生成有声书"按钮 | 在写作编辑器完成状态添加"一键生成有声书"入口，显示导出预览（角色数、章节数、语段数） | 3.2 |

**验收标准：**
- 写作完成后点击"生成有声书"→ 自动创建有声书工作区
- 角色音色自动导入，无需重新配置
- 语段标注自动导入，无需 AI 重新分析
- 直接进入 Phase 3 生成阶段

---

### Phase 4：兼容模式与打磨（预计 2-3 天）

**目标：** 确保旧数据兼容，优化用户体验。

| 任务 | 说明 | 依赖 |
|------|------|------|
| 4.1 纯文本兼容模式 | 对没有预标注的小说，保留原有 AI 分析流程（作为 fallback） | Phase 3 |
| 4.2 语段编辑器 | 在写作编辑器中，可以查看和手动编辑解析后的语段列表（侧边面板） | 3.1 |
| 4.3 批量情感标注 | 一键为整章内容添加情感标注（调用 LLM） | 3.1 |
| 4.4 导出预览 | 导出到有声书前，显示预览：角色列表（含音色状态）、章节数、语段数、缺失配置警告 | 3.5 |
| 4.5 错误处理与提示 | 音色配置不完整时的友好提示、缺失角色时的自动创建旁白角色等 | Phase 3 |
| 4.6 样式统一 | 统一深色主题风格，确保小说创作模块与有声书模块视觉一致 | Phase 2 |

**验收标准：**
- 无预标注的小说也能正常走通流程
- 可以手动编辑语段标注
- 导出前有清晰的预览和警告
- 整体 UI 风格统一

---

### Phase 5：优化与扩展（预计 2-3 天）

**目标：** 性能优化，功能扩展。

| 任务 | 说明 | 依赖 |
|------|------|------|
| 5.1 Token 节省统计 | 显示因预标注而节省的 token 数量（对比 AI 分析模式） | Phase 4 |
| 5.2 增量更新 | 小说修改后，只更新变化的语段，不重新导出全部 | Phase 3 |
| 5.3 世界观扩展（可选） | 如需要，可逐步迁移 ai-novel 的复杂世界观功能（势力、地点、规则系统） | Phase 2 |
| 5.4 向量知识库（可选） | 迁移 ai-novel 的向量搜索功能，用于写作时的上下文检索 | Phase 2 |
| 5.5 全局 AI 助手（可选） | 迁移 ai-novel 的浮动 AI 助手窗口 | Phase 2 |

---

## 八、关键实现细节

### 8.1 语段解析算法

```typescript
/**
 * 解析带标注的小说文本，生成结构化语段
 * 支持格式：
 *   [旁白] 文本内容
 *   [角色名] "对话内容"
 *   [角色名|情感] "对话内容"
 *   [角色名|情感|风格] "对话内容"
 */
function parseNovelSegments(text: string, characters: NovelCharacter[]): NovelSegment[] {
  const lines = text.split('\n').filter(line => line.trim());
  const segments: NovelSegment[] = [];
  const speakerMap = new Map(characters.map(c => [c.name, c.id]));

  for (const line of lines) {
    const match = line.match(/^\[([^\]]+)\]\s*(.+)$/);
    if (!match) {
      // 无标记的行视为旁白续段
      if (segments.length > 0 && segments[segments.length - 1].type === 'narration') {
        segments[segments.length - 1].text += '\n' + line;
      }
      continue;
    }

    const [, tag, text] = match;
    const parts = tag.split('|');
    const speaker = parts[0].trim();
    const emotion = parts[1]?.trim();
    const style = parts[2]?.trim();

    const isNarration = speaker === '旁白' || speaker === '叙述';
    segments.push({
      id: `seg_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
      type: isNarration ? 'narration' : 'dialogue',
      speaker: isNarration ? '旁白' : speaker,
      characterId: isNarration ? undefined : speakerMap.get(speaker),
      text: text.replace(/^["""]|["""]$/g, ''), // 去除引号
      emotion,
      style,
      chapterId: '', // 由调用方填充
      order: segments.length,
    });
  }

  return segments;
}
```

### 8.2 AI 写作 Prompt 增强

```typescript
const WRITING_SYSTEM_PROMPT = `
你是一位专业的小说创作者。请严格遵守以下格式规范：

## 格式规范
1. 每个语段独立成行，语段之间用空行分隔
2. 旁白段落以 [旁白] 开头
3. 对话段落以 [角色名] 开头，角色名必须与提供的角色列表完全一致
4. 可在角色名后添加情感标注：[角色名|情感]
5. 可在情感后添加风格标注：[角色名|情感|风格]

## 示例
[旁白] 林风站在山崖边，望着远方的云海。山风呼啸，吹动他的衣袍。
[林风|坚定] "师父，我决定了。"
[旁白] 玄清子转过身，目光复杂地看着面前的年轻人。
[玄清子|凝重] "你确定？这一去，便再无回头之路。"
[林风|坚定|语速慢] "我确定。"

## 角色列表
{角色列表，包含姓名、性别、性格描述}

## 章节大纲
{当前章节的大纲}
`;
```

### 8.3 导出到有声书的 API 设计

```typescript
// POST /api/audiobook/from-novel
// Request Body: NovelToAudiobookExport
// Response: { workspaceId: string, summary: ExportSummary }

interface ExportSummary {
  charactersImported: number;      // 导入的角色数
  charactersWithVoice: number;     // 已配置音色的角色数
  chaptersImported: number;        // 导入的章节数
  segmentsImported: number;        // 导入的语段数
  segmentsWithEmotion: number;     // 已标注情感的语段数
  narratorImported: boolean;       // 是否导入了旁白音色
  warnings: string[];              // 警告信息（如：角色XX未配置音色）
}
```

---

## 九、Token 节省分析

以 10 万字长篇小说（30 章，约 3000 个语段）为例：

| 步骤 | 传统流程（AI分析） | 优化流程（预标注） | 节省 |
|------|-------------------|-------------------|------|
| 角色分析 | 30 次 × ~2000 token = 60,000 | 0（写作时已创建） | **60,000** |
| 文本分段 | 30 次 × ~1500 token = 45,000 | 0（写作时已分段） | **45,000** |
| 情感标注 | 30 次 × ~3000 token = 90,000 | 0（写作时已标注） | **90,000** |
| 音色配置 | 30min 人工操作 | 0（角色已绑定） | **30min** |
| **总计** | **~195,000 token + 30min** | **0 token + 0min** | **100%** |

---

## 十、风险与应对

| 风险 | 影响 | 应对 |
|------|------|------|
| ai-novel 组件依赖复杂 | 迁移工作量大 | 只迁移核心功能，去掉向量数据库、一致性检查等高级功能（后续可选添加） |
| App.tsx 单文件过大 | 维护困难 | 重构为多组件架构，按功能拆分 |
| 写作格式限制影响创作体验 | 用户不习惯标注 | 支持"兼容模式"（无标注纯文本），导出时再 AI 分析 |
| 音色配置增加角色创建复杂度 | 用户困惑 | 音色配置设为可选，不配置的角色在有声书阶段再处理 |
| Electron 环境差异 | ai-novel 依赖 Electron IPC | 统一使用 Express API，去掉 IPC 依赖 |

---

## 十一、里程碑时间线

```
Week 1: Phase 1 + Phase 2 (前半)
  ├── Day 1-2: 基础架构（类型定义、路由重构、Layout 组件）
  ├── Day 3-4: 灵感构思 + 世界观 + 角色创建（含音色配置）
  └── Day 5:   大纲 + 章节大纲

Week 2: Phase 2 (后半) + Phase 3
  ├── Day 6-7:  写作编辑器（含自动标注）
  ├── Day 8:    旁白风格自动生成 + 语段解析器
  ├── Day 9:    导出 API + 有声书 pipeline 增强
  └── Day 10:   UI "生成有声书"按钮 + 导出预览

Week 3: Phase 4 + Phase 5
  ├── Day 11-12: 兼容模式 + 语段编辑器 + 批量标注
  ├── Day 13:    错误处理 + 样式统一
  └── Day 14-15: 测试 + 优化 + 文档
```

**总预计工期：3 周（15 个工作日）**

---

## 附录 A：从 ai-novel 需要迁移的文件清单

| 源文件 | 目标位置 | 迁移方式 |
|--------|----------|----------|
| `src/shared/types.ts` 中的 Character, Chapter 类型 | `src/types/novel.ts` | 精简后迁移，增加 voiceConfig |
| `src/renderer/features/inspiration/` | `src/features/novel/inspiration/` | 适配 AI 服务后迁移 |
| `src/renderer/features/characters/` | `src/features/novel/characters/` | 适配 + 增加音色配置 UI |
| `src/renderer/features/outline/` | `src/features/novel/outline/` | 适配 AI 服务后迁移 |
| `src/renderer/features/chapters/` | `src/features/novel/chapters/` | 适配 AI 服务后迁移 |
| `src/renderer/features/writing/WritingEditor.tsx` | `src/features/novel/writing/` | 核心迁移，增强标注功能 |
| `src/renderer/features/assistant/services/aiService.ts` | `src/services/ai.ts` | 重写为 Express API 调用 |
| `src/renderer/features/writing/services/` | `src/features/novel/writing/services/` | 适配后迁移 |
| `src/renderer/app/app-shell/Sidebar.tsx` | `src/components/Sidebar.tsx` | 重写，融合两个项目的导航 |

**不需要迁移的：**
- Electron IPC 相关代码（`preload.js`, `main.js` 中的 IPC handler）
- 向量数据库相关（Vectra, ChromaDB）
- 一致性检查系统
- AI 卡片系统
- 版本检查模块
- `@google/genai` SDK（改用 OpenAI 兼容格式）

## 附录 B：从铸光工作站保留不动的代码

| 文件/模块 | 说明 |
|-----------|------|
| `server/index.ts` 中的 TTS 相关路由 | `/api/tts/voiceclone`, `/api/tts/voicedesign` 等 |
| `server/index.ts` 中的有声书 pipeline | Phase 1-3 完整流程 |
| `server/index.ts` 中的 workspace CRUD | 扩展支持 novel 类型 |
| Board 模式的 React Flow 代码 | 完全保留 |
| Electron 打包配置 | 不变 |
| `data/settings.json` 管理 | 不变 |
| 录音功能 | 复用到角色音色录制 |
