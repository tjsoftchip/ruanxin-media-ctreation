# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

铸光创作工作站 — 一站式 AI 创作平台，支持三种工作模式：

1. **小说创作 (Novel)** — 从灵感构思到完整小说的 6 步工作流：灵感 → 世界观 → 角色 → 大纲 → 章节 → 写作。支持流式 AI 写作、知识库注入、Prompt 模板选择、Token 用量显示、选中文本编辑、批量生成、情感标注、摘要提取、导出 TXT。
2. **有声书生成 (Audiobook)** — 小说→有声书流水线：文本分段 → 角色分析 → 音色生成 → 情感标注 → 批量 TTS 合成。
3. **画板模式 (Board)** — React Flow 可视化节点编辑器，用于语音克隆和语音设计。

### 核心创新：写作即标注
在小说写作阶段自动嵌入 `[角色名|情感]` 标注，使有声书 pipeline 跳过所有 AI 分析步骤，直接进入 TTS 生成，节省 ~195,000 tokens / 10万字。

## Commands

| Command | Purpose |
|---|---|
| `npm run dev` | Start full dev env (Express on `:3001` + Vite on `:5173`, `/api` proxied) |
| `npm run dev:client` | Vite frontend only |
| `npm run dev:server` | Express backend only (hot-reload via tsx) |
| `npm run build` | Production build: `tsc -b` + `vite build` + esbuild bundle server to `build/server/index.cjs` |
| `npm run electron` | Build + launch Electron desktop app |
| `npm run dist:win` | Build + package Windows NSIS installer (output in `release/`) |

No test runner, linter, or formatter is configured.

## Environment

Copy `.env.example` to `.env` and set:
- `MIMO_API_KEY` — MiMo API key for TTS and LLM calls
- `PORT` — server port (default 3001)

Optional env vars:
- `MIMO_DATA_DIR` — data storage directory (default `data/`)
- `MIMO_STATIC_DIR` — static file serving directory (for Electron/production)
- `MIMO_NO_AUTO_LISTEN` — set to `"1"` to prevent auto-starting server (used by Electron)

LLM settings (baseUrl, apiKey, modelName) are stored in `data/settings.json` alongside TTS API settings, and can be configured via the UI settings modal or `PUT /api/llm/settings`.

## Architecture

### Source Files

| File | Lines | Role |
|---|---|---|
| `src/App.tsx` | ~4500 | React frontend: workspace management, routing (board/audiobook/novel), 7 custom node types, audiobook console, novel console, workspace creation dialog |
| `server/index.ts` | ~4000 | Express 5 API server: TTS proxying, workspace CRUD (board/audiobook/novel), audiobook pipeline, novel LLM proxy, import/export |
| `src/types/novel.ts` | ~450 | Novel creation type definitions (NovelProject, NovelCharacter, NovelSegment, world-building types, AI types) |
| `src/components/novel/` | ~8000 | Novel creation module: NovelConsole, 6 step components, world-building modules, relationship diagram, shared components, AI service, segment parser, prompts |
| `electron/main.cjs` | ~80 | Electron main process: starts server on dynamic port, loads in BrowserWindow |

### Project Structure

```
mimo-tts-studio/
├── src/
│   ├── App.tsx                    # Frontend monolith (all React code)
│   ├── main.tsx                   # React entry point
│   ├── styles.css                 # All CSS (~2200 lines, dark theme with gold accents)
│   ├── types/
│   │   └── novel.ts               # Novel creation type definitions
│   └── components/
│       └── novel/                 # Novel creation module
│           ├── NovelConsole.tsx           # Main console (step navigation + export)
│           ├── StepInspiration.tsx        # Step 0: Inspiration (streaming + templates + knowledge)
│           ├── StepWorldBuilding.tsx      # Step 1: World-building (modular system)
│           ├── StepCharacters.tsx         # Step 2: Character creation + voice config + relationship diagram
│           ├── StepOutline.tsx            # Step 3: Outline generation (streaming + templates)
│           ├── StepChapters.tsx           # Step 4: Chapter outline (continue writing + world relations)
│           ├── StepWriting.tsx            # Step 5: Writing editor (streaming + batch + selection edit + export)
│           ├── RelationshipDiagram.tsx    # SVG interactive relationship graph
│           ├── WorldBuildingModules.tsx   # Modular world-building system (9 modules + 13 genre presets)
│           ├── SharedComponents.tsx       # Reusable: PromptTemplateSelector, KnowledgeSelector, TokenDisplay, OutputModeToggle
│           ├── aiService.ts              # LLM call wrapper (traditional + streaming + knowledge context builder)
│           ├── SegmentParser.ts           # Segment parser + text annotator
│           └── novelPrompts.ts            # AI prompt templates
├── server/
│   └── index.ts                   # Backend monolith
├── electron/
│   └── main.cjs                   # Electron main process
├── data/                          # Runtime data (gitignored)
│   ├── workspaces/                # Per-workspace JSON files
│   │   ├── index.json             # Workspace index
│   │   └── {id}.json              # Per-workspace data
│   └── settings.json              # API + LLM settings
├── build/server/                  # esbuild-bundled server (gitignored)
├── dist/                          # Vite frontend build (gitignored)
├── release/                       # Electron-builder output (gitignored)
├── .env.example
├── package.json
├── vite.config.ts
├── tsconfig.json
└── tsconfig.server.json
```

### Workspace Types

| Type | Description | Data |
|------|-------------|------|
| `board` | Visual node editor (React Flow) | nodes, edges, stashItems |
| `audiobook` | Novel-to-audiobook pipeline | characters, segments, products, chapters |
| `novel` | Novel creation workflow | inspiration, characters (with voiceConfig), outline, chapters, worldData, knowledge |

### Data Flow

```
User Browser (React)
    │
    │  /api/* (proxied by Vite in dev, or served by Express in prod)
    ▼
Express 5 Server (:3001)
    │
    ├─→ api.xiaomimimo.com/v1/chat/completions  (TTS: voiceclone/voicedesign)
    └─→ LLM baseUrl/chat/completions             (LLM: novel AI features)
    │
    ▼
Back to client (audio as base64 data URLs, text as JSON)
```

## Novel Creation Pipeline

### Step 0: Inspiration
- User inputs inspiration text → AI generates title + synopsis
- Supports streaming output, prompt template selection, knowledge injection
- Output mode toggle (streaming/traditional)

### Step 1: World-Building
- **Modular system**: 9 modules (power, levels, geography, society, history, culture, tech, economy, races)
- **13 genre presets**: xuanhuan, xianxia, wuxia, scifi, fantasy, historical, modern, romance, mystery, horror, apocalypse, game, custom
- Selecting a genre auto-checks relevant modules
- All modules are optional

### Step 2: Characters
- AI generates 3-5 characters with 13+ fields each
- Manual character creation
- Voice configuration: design mode (text description) or clone mode (reference audio)
- AI voice description optimization
- Voice sample generation
- Relationship diagram (SVG interactive, drag-and-drop)
- Narrator style configuration (auto-generate from world setting)

### Step 3: Outline
- AI generates novel outline from title, intro, characters
- Streaming output, knowledge injection, template selection

### Step 4: Chapters
- AI parses outline into 20-30 chapters
- Continue writing (append 5-10 more chapters)
- World relation editor per chapter (location, faction, timeline, story date)
- Enter writing editor per chapter

### Step 5: Writing
- Streaming AI writing with configurable context
- Batch generation (5 chapters at once)
- Selection-based AI editing with quick commands
- Batch emotion annotation
- Chapter summary extraction
- AI history recording with restore
- Export to TXT (chapter selection modal)
- Export to audiobook (creates audiobook workspace)
- Segment preview panel (real-time NovelSegment parsing)

### Export to Audiobook
- Parses `[角色名|情感]` annotations into NovelSegment[]
- Creates audiobook workspace with pre-configured characters and segments
- Skips AI analysis steps (saves ~195,000 tokens per 100k-word novel)

## Audiobook Pipeline

Three phases:

### Phase 1: Character Creation
- Text segmentation via LLM (`mimo-v2.5-pro`)
- Character analysis via LLM (`mimo-v2-omni`)
- Voice generation: designed (text description → `/api/tts/voicedesign`) or cloned (reference audio → `/api/tts/voiceclone`)

### Phase 2: Annotation
- AI auto-annotation: role identification + emotion/delivery direction
- Manual segment editing

### Phase 3: Generation
- Batch TTS generation (20 concurrent)
- Per-product: character voice as reference + segment emotion as instruction + segment text as content
- Frontend polls every 1.5s for completion

## Board Mode (React Flow)

7 custom node types:

| Node | Type Key | Description |
|---|---|---|
| Reference Audio | `referenceAudio` | Upload/record voice sample |
| Voice Style | `voiceStyle` | Director text for emotion/expression |
| Prompt | `prompt` | Text content to synthesize |
| Voice Clone | `voiceClone` | Main TTS node (multipart) |
| Voice Design | `voiceDesign` | TTS with designed voice (JSON) |
| Artifact | `artifact` | Output node with audio player |
| Comment | `comment` | Free-text note on canvas |

## Backend API Endpoints

### TTS & AI
| Method | Path | Description |
|---|---|---|
| POST | `/api/tts/voiceclone` | Voice cloning (multipart) |
| POST | `/api/tts/voicedesign` | Voice design (JSON) |
| POST | `/api/voice-style/optimize` | AI optimize voice style |
| POST | `/api/voice-design/optimize` | AI optimize voice design |

### Workspace CRUD
| Method | Path | Description |
|---|---|---|
| GET | `/api/workspaces` | List all workspaces |
| GET | `/api/workspaces/:id` | Get workspace |
| POST | `/api/workspaces` | Create board workspace |
| POST | `/api/workspaces/smart` | AI-generated board |
| PUT | `/api/workspaces/:id` | Update workspace |
| DELETE | `/api/workspaces/:id` | Delete workspace |

### Audiobook Pipeline
| Method | Path | Description |
|---|---|---|
| POST | `/api/audiobook` | Create audiobook workspace |
| POST | `/api/audiobook/:id/chapters` | Add chapter |
| POST | `/api/audiobook/:id/characters/analyze` | AI analyze characters |
| POST | `/api/audiobook/:id/characters/:charId/voice` | Generate voice |
| POST | `/api/audiobook/:id/annotate` | AI auto-annotate |
| POST | `/api/audiobook/:id/generate` | Batch generate |

### Novel Pipeline
| Method | Path | Description |
|---|---|---|
| POST | `/api/novel` | Create novel workspace |
| POST | `/api/novel/import` | Import TXT novel |
| POST | `/api/novel/:id/export-audiobook` | Export to audiobook |
| POST | `/api/llm/chat` | LLM chat proxy |
| POST | `/api/llm/chat/stream` | LLM streaming proxy |

### Config & Settings
| Method | Path | Description |
|---|---|---|
| GET/PUT | `/api/settings` | TTS API settings |
| GET/PUT | `/api/llm/settings` | LLM settings |
| POST | `/api/models` | Fetch available models |

## MiMo Models Used

| Model | Usage |
|---|---|
| `mimo-v2.5-tts-voiceclone` | Voice cloning TTS |
| `mimo-v2.5-tts-voicedesign` | Voice design TTS |
| `mimo-v2.5-pro` | Novel AI features, text segmentation, character analysis, annotation |
| `mimo-v2-flash` | Voice style optimization |
| `mimo-v2-omni` | Character analysis from novel text |

## Key Implementation Patterns

### Audio Transport
All audio stored as **base64 data URLs** (`data:audio/wav;base64,...`).

### Workspace Persistence
- Per-file storage: `data/workspaces/{id}.json` with `index.json`
- Atomic writes: write-to-.tmp-then-rename pattern
- Serialization queue: `workspaceWriteQueue` prevents concurrent corruption

### Auto-Save
- 30-second debounce on state changes
- `autoSaveKey` computed from serialized state

### Frontend State Management
No external state library. All state in `StudioApp` component via `useState`/`useRef`.

### LLM Settings
- Stored in `data/settings.json` alongside TTS settings
- Frontend persists in localStorage, sends as request headers (`X-LLM-Base-URL`, `X-LLM-API-Key`, `X-LLM-Model`)

## Electron Integration

`electron/main.cjs`:
1. Sets `MIMO_NO_AUTO_LISTEN=1`
2. Sets `MIMO_DATA_DIR` to `app.getPath("userData")`
3. Sets `MIMO_STATIC_DIR` to built frontend assets
4. `require()`s the built server CJS bundle
5. Calls `startServer(0, "127.0.0.1")` for a dynamic port
6. Creates `BrowserWindow` pointing to `http://127.0.0.1:{port}`

## Tech Stack

- **Frontend**: React 19 + TypeScript + Vite 7 + @xyflow/react 12 + Lucide React + JSZip
- **Backend**: Express 5 + TypeScript + multer + dotenv
- **Desktop**: Electron 41 + electron-builder 26
- **Module System**: ESM (`"type": "module"`)
- **Target**: ES2022, Node 22
