# 铸光创作工作站

一站式 AI 创作平台：小说创作 → 有声书生成 → 音频处理。

从小说到有声书的完整工作流，支持语音克隆、语音设计、自动标注、批量生成。

## 功能特性

### 小说创作（Novel）
- **灵感构思** — AI 生成书名和简介，支持流式输出
- **世界观构建** — 模块化系统：力量体系、等级划分、地理环境、社会制度、历史背景、文化风俗、科技水平、经济体系、种族设定
- **角色创建** — AI 生成角色（13+ 字段），音色配置（设计/克隆），角色关系图
- **大纲生成** — AI 生成小说大纲，支持知识库注入
- **章节大纲** — AI 拆分章节，支持续写、世界关联编辑
- **写作编辑器** — 流式 AI 写作、选中文本编辑、批量生成、情感标注、摘要提取、导出 TXT

### 有声书生成（Audiobook）
- **角色音色库** — AI 分析角色、生成音色（设计/克隆两种模式）
- **自动标注** — AI 识别说话人和情感
- **批量生成** — 20 路并发 TTS 生成，支持重试和单条重生成
- **多章节管理** — 支持添加、切换、编辑多个章节

### 画板模式（Board）
- **可视化节点编辑器** — React Flow 拖拽连线
- **语音克隆** — 参考音频 + 文本 → 克隆语音
- **语音设计** — 文字描述 → 全新音色
- **智能画板** — AI 一键生成完整节点工作流
- **音频暂存区** — 保存、管理、回放生成的音频

### 核心创新：写作即标注
在小说写作阶段自动嵌入说话人和情感标注，使有声书 pipeline 跳过所有 AI 分析步骤，节省 ~195,000 tokens / 10万字。

## 快速开始

### 环境要求
- Node.js >= 22
- npm

### 安装

```bash
git clone <repo-url>
cd mimo-tts-studio
npm install
```

### 配置

复制 `.env.example` 为 `.env`，填入你的 API Key：

```bash
cp .env.example .env
```

### 启动开发环境

```bash
npm run dev
```

启动后访问：
- 前端: http://localhost:5173
- 后端: http://localhost:3001

### 单独启动

```bash
npm run dev:client   # 仅前端 (Vite)
npm run dev:server   # 仅后端 (Express)
```

## 构建与打包

### Web 构建

```bash
npm run build
```

输出：
- `dist/` — 前端静态资源
- `build/server/index.cjs` — 服务端 bundle

### Electron 桌面应用

```bash
npm run electron      # 构建并启动桌面应用
npm run dist:win      # 构建并打包 Windows 安装程序 (输出到 release/)
```

## 项目结构

```
mimo-tts-studio/
├── src/
│   ├── App.tsx                    # 前端主应用（工作区管理、路由、节点编辑器）
│   ├── main.tsx                   # React 入口
│   ├── styles.css                 # 全局样式（深色主题 + 金色点缀）
│   ├── types/
│   │   └── novel.ts               # 小说创作类型定义
│   └── components/
│       └── novel/                 # 小说创作模块
│           ├── NovelConsole.tsx           # 主控台（步骤导航 + 导出）
│           ├── StepInspiration.tsx        # Step 0: 灵感构思
│           ├── StepWorldBuilding.tsx      # Step 1: 世界观构建（模块化）
│           ├── StepCharacters.tsx         # Step 2: 角色创建 + 音色配置
│           ├── StepOutline.tsx            # Step 3: 大纲生成
│           ├── StepChapters.tsx           # Step 4: 章节大纲
│           ├── StepWriting.tsx            # Step 5: 写作编辑器
│           ├── RelationshipDiagram.tsx    # 角色关系图（SVG 交互式）
│           ├── WorldBuildingModules.tsx   # 世界观模块化系统
│           ├── SharedComponents.tsx       # 可复用组件（模板选择、知识库、Token显示）
│           ├── aiService.ts              # LLM 调用封装
│           ├── SegmentParser.ts           # 语段解析器
│           └── novelPrompts.ts            # AI prompt 模板
├── server/
│   └── index.ts                   # Express API 服务
├── electron/
│   └── main.cjs                   # Electron 主进程
├── data/                          # 运行时数据（gitignored）
│   ├── workspaces/                # 工作区 JSON 文件
│   └── settings.json              # API 配置持久化
├── .env.example                   # 环境变量模板
├── package.json
├── vite.config.ts
└── tsconfig.json
```

## 工作区类型

| 类型 | 说明 | 数据 |
|------|------|------|
| `board` | 可视化节点编辑器 | nodes, edges, stashItems |
| `audiobook` | 有声书生成流水线 | characters, segments, products, chapters |
| `novel` | 小说创作工作流 | inspiration, characters, outline, chapters, worldData |

## API 接口

### TTS & AI
| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/tts/voiceclone` | 语音克隆 |
| POST | `/api/tts/voicedesign` | 语音设计 |
| POST | `/api/voice-style/optimize` | AI 优化语音风格 |
| POST | `/api/voice-design/optimize` | AI 优化语音设计描述 |

### 工作区
| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/workspaces` | 获取所有工作区 |
| GET | `/api/workspaces/:id` | 获取单个工作区 |
| POST | `/api/workspaces` | 创建画板工作区 |
| POST | `/api/workspaces/smart` | AI 智能生成画板 |
| PUT | `/api/workspaces/:id` | 更新工作区 |
| DELETE | `/api/workspaces/:id` | 删除工作区 |

### 有声书
| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/audiobook` | 创建有声书工作区 |
| POST | `/api/audiobook/:id/chapters` | 添加章节 |
| POST | `/api/audiobook/:id/characters/analyze` | AI 分析角色 |
| POST | `/api/audiobook/:id/characters/:charId/voice` | 生成角色音色 |
| POST | `/api/audiobook/:id/annotate` | AI 自动标注 |
| POST | `/api/audiobook/:id/generate` | 批量生成音频 |

### 小说创作
| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/novel` | 创建小说工作区 |
| POST | `/api/novel/import` | 导入纯文本小说 |
| POST | `/api/novel/:id/export-audiobook` | 导出到有声书 |
| POST | `/api/llm/chat` | LLM 聊天代理 |
| POST | `/api/llm/chat/stream` | LLM 流式聊天代理 |

### 配置
| 方法 | 路径 | 说明 |
|---|---|---|
| GET/PUT | `/api/settings` | TTS API 配置 |
| GET/PUT | `/api/llm/settings` | LLM 配置 |
| POST | `/api/models` | 获取可用模型列表 |

## 技术栈

- **前端**: React 19 + TypeScript + Vite 7 + @xyflow/react 12 + Lucide React
- **后端**: Express 5 + TypeScript + multer + dotenv
- **桌面**: Electron 41 + electron-builder 26
- **AI**: 小米 MiMo TTS API + MiMo LLM API

## License

该项目基于小米Mimo模型提供核心能力，并非Mimo品牌或小米产品；项目完全由ClaudeCode+mimo-v2.5-pro编写，无人工编写成分。
