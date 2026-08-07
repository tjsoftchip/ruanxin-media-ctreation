# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

软芯媒体创作 — 一站式 AI 创作平台，支持四种工作模式：

1. **小说创作 (Novel)** — 从灵感构思到完整小说的 6 步工作流：灵感 → 世界观 → 角色 → 大纲 → 章节 → 写作。支持流式 AI 写作、知识库注入、Prompt 模板选择、Token 用量显示、选中文本编辑、批量生成、情感标注、摘要提取、导出 TXT。
2. **有声书生成 (Audiobook)** — 小说→有声书流水线：文本分段 → 角色分析 → 音色生成 → 情感标注 → 批量 TTS 合成。
3. **画板模式 (Board)** — React Flow 可视化节点编辑器，用于语音克隆和语音设计。
4. **漫剧模式 (Videobook)** — AI 漫剧制作：小说解析 → 角色定妆 → 场景分镜 → 文生图 → 图生视频 → TTS 配音 → 音视频合成。支持 ComfyUI 本地后端和 Agnes AI 云端后端。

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

All model settings (LLM baseUrl/apiKey/modelName, TTS provider, ComfyUI URL, Agnes AI, proxy) are stored in `data/settings.json` and configured via the UI settings modal.

## Architecture

### Source Files

| File | Lines | Role |
|---|---|---|
| `src/App.tsx` | ~5380 | React frontend: workspace management, routing (board/audiobook/novel/videobook), 7 custom node types, all consoles, settings modal |
| `src/types/novel.ts` | ~751 | Novel + videobook type definitions |
| `src/styles.css` | ~2574 | All CSS (dark theme with gold accents) |
| `src/components/novel/` | ~8000 | Novel creation module: NovelConsole, 6 step components, world-building modules, relationship diagram, shared components, AI service, segment parser, prompts |
| `server/index.ts` | ~122 | Express 5 entry point: middleware, static files, route registration |
| `server/routes/` | ~5550 | Modular route handlers: settings, prompts, models, llm, voice, workspaces, audiobook, novel, tts, videobook |
| `server/services/` | ~1540 | Business logic: storage, llm, tts, audio, comic, task-queue, fs |
| `server/providers/` | ~360 | TTS providers: MiMo, MOSS-TTS |
| `server/comfyui/` | ~640 | Image/video backends: ComfyUI, Agnes AI, backend factory |
| `server/proxy.ts` | ~32 | HTTP proxy support via undici ProxyAgent |
| `electron/main.cjs` | ~82 | Electron main process |

### Project Structure

```
mimo-tts-studio/
├── src/
│   ├── App.tsx                    # Frontend monolith (all React code)
│   ├── main.tsx                   # React entry point
│   ├── styles.css                 # All CSS
│   ├── types/
│   │   └── novel.ts               # Novel + videobook type definitions
│   └── components/
│       └── novel/                 # Novel creation module
│           ├── NovelConsole.tsx
│           ├── StepInspiration.tsx
│           ├── StepWorldBuilding.tsx
│           ├── StepCharacters.tsx
│           ├── StepOutline.tsx
│           ├── StepChapters.tsx
│           ├── StepWriting.tsx
│           ├── RelationshipDiagram.tsx
│           ├── WorldBuildingModules.tsx
│           ├── SharedComponents.tsx
│           ├── aiService.ts
│           ├── SegmentParser.ts
│           └── novelPrompts.ts
├── server/
│   ├── index.ts                   # Express entry point
│   ├── types.ts                   # Server-side type definitions (StoredSettings, etc.)
│   ├── util.ts                    # Utilities
│   ├── proxy.ts                   # HTTP proxy via undici
│   ├── routes/
│   │   ├── index.ts               # Route registration
│   │   ├── settings.ts            # Settings CRUD (API, LLM, TTS, ComfyUI, proxy, Agnes, videobook)
│   │   ├── prompts.ts             # Prompt template management
│   │   ├── models.ts              # Fetch available LLM models
│   │   ├── llm.ts                 # LLM chat proxy (streaming + non-streaming)
│   │   ├── voice.ts               # Voice style/design optimization
│   │   ├── workspaces.ts          # Workspace CRUD
│   │   ├── audiobook.ts           # Audiobook pipeline
│   │   ├── novel.ts               # Novel pipeline
│   │   ├── tts.ts                 # TTS endpoints (voiceclone, voicedesign)
│   │   └── videobook.ts           # Videobook pipeline (~2100 lines)
│   ├── services/
│   │   ├── storage.ts             # Settings + workspace persistence
│   │   ├── llm.ts                 # LLM config builder
│   │   ├── tts.ts                 # TTS synthesis service
│   │   ├── audio.ts               # Audio URL resolution
│   │   ├── comic.ts               # Comic page composition + PDF export
│   │   ├── task-queue.ts          # Background task queue for videobook
│   │   └── fs.ts                  # Filesystem utilities
│   ├── providers/
│   │   ├── index.ts               # Provider factory
│   │   ├── types.ts               # TtsProvider interface
│   │   ├── mimo.ts                # MiMo TTS provider
│   │   └── moss-tts.ts            # MOSS-TTS provider
│   └── comfyui/
│       ├── backend-types.ts       # IImageBackend / IVideoBackend interfaces
│       ├── backend-factory.ts     # Create image/video backends from settings
│       ├── agnes-image-backend.ts # Agnes AI image generation
│       ├── agnes-video-backend.ts # Agnes AI video generation
│       ├── comfyui-backend.ts     # ComfyUI local backend
│       ├── client.ts              # ComfyUI HTTP client
│       ├── workflows.ts           # Workflow definitions (sulphur2 / LTXV)
│       └── types.ts               # ComfyUI-specific types
├── electron/
│   └── main.cjs                   # Electron main process
├── data/                          # Runtime data (gitignored)
│   ├── workspaces/                # Per-workspace JSON files
│   │   ├── index.json             # Workspace index
│   │   └── {id}.json              # Per-workspace data
│   └── settings.json              # All settings (API, LLM, TTS, ComfyUI, Agnes, proxy, videobook)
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
| `videobook` | AI comic/drama production | scenes, characters, episodes, comfyuiUrl, workflowId, status |

### Data Flow

```
User Browser (React)
    │
    │  /api/* (proxied by Vite in dev, or served by Express in prod)
    ▼
Express 5 Server (:3001)
    │
    ├─→ api.xiaomimimo.com/v1/chat/completions  (TTS: voiceclone/voicedesign)
    ├─→ LLM baseUrl/chat/completions             (LLM: novel AI features)
    ├─→ ComfyUI (local, :8188)                   (image/video generation)
    ├─→ apihub.agnes-ai.com/v1                   (Agnes: image/video generation)
    └─→ MOSS-TTS (local, :8085)                  (alternative TTS)
    │
    └─→ HTTP Proxy (optional, per-service toggle)
    │
    ▼
Back to client (audio as base64 data URLs, text as JSON)
```

## Settings Storage (`data/settings.json`)

```jsonc
{
  "apiKey": "string",        // MiMo TTS API key (root-level)
  "apiEndpoint": "string",   // MiMo TTS endpoint
  "llm": {
    "baseUrl": "https://api.xiaomimimo.com/v1",
    "apiKey": "",
    "modelName": "mimo-v2.5-pro"
  },
  "ttsProvider": { "name": "mimo" | "moss-tts", "baseUrl": "?", "model": "?", "apiKey": "?" },
  "comfyui":  { "url": "http://127.0.0.1:8188" },
  "proxy":    { "url": "", "applyTo": { "llm": false, "image": false, "video": false, "tts": false } },
  "agnes":    { "apiKey": "", "baseUrl": "https://apihub.agnes-ai.com/v1", "imageModel": "agnes-image-2.1-flash", "videoModel": "agnes-video-v2.0" },
  "videobook":{ "backend": "comfyui" | "agnes" },
  "prompts":  [ { "id": "", "category": "", "name": "", "content": "" } ]
}
```

### Settings Resolution

| Setting | Storage | UI | Notes |
|---|---|---|---|
| MiMo TTS key/endpoint | `.env` + `settings.json` | Settings → TTS | Triple-stored (env/json/localStorage) |
| LLM config | `settings.json` | Settings → LLM | Authoritative; localStorage is UI hint only |
| TTS provider | `settings.json` | Settings → TTS | |
| ComfyUI URL | `settings.json` | Settings → ComfyUI | Also per-workspace override |
| Proxy | `settings.json` | Settings → 代理 | Per-service toggle (llm/image/video/tts) |
| Agnes AI | `settings.json` | Settings → Agnes AI | Key, URL, image model, video model |
| Videobook backend | `settings.json` | Settings → 漫剧后端 | `comfyui` or `agnes` |
| Prompts | `settings.json` | Settings → 提示词管理 | |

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

## Videobook Pipeline (漫剧)

### Pipeline Stages

1. **Novel Parsing** (`POST /api/videobook/:id/parse-novel`)
   - Extract characters with costumes from novel text
   - Split into scenes with character assignments
   - LLM-powered analysis

2. **Character Design** (`POST /api/videobook/:id/batch-generate-character-images`)
   - Generate T2I prompts for each character
   - Generate costume reference images
   - AI portrait generation via configured backend

3. **Scene Storyboard** (`POST /api/videobook/:id/scenes/batch-two-step-storyboard`)
   - Two-step generation: Content Layer → Visual Layer
   - Generates imagePrompt (T2I) and videoPrompt (I2V) per scene

4. **Image Generation** (`POST /api/videobook/:id/scenes/batch-images`)
   - Batch scene image generation (first frame + last frame)
   - Supports character reference images for consistency
   - Injects previous scene's last frame for continuity

5. **Video Generation** (`POST /api/videobook/:id/scenes/batch-videos`)
   - Image-to-video with optional keyframe (first + last frame)
   - Duration auto-calculated from audio length

6. **Audio Generation** (`POST /api/videobook/:id/scenes/:sceneId/audio`)
   - Per-utterance TTS synthesis (dialogue, voiceover, sfx)
   - Character voice matching via voiceDescription or referenceAudioUrl

7. **Render / Export** (`POST /api/videobook/:id/render`)
   - Formats: `video` (mp4), `comic` (pdf), `audiobook-comic`, `capcut` (draft JSON)
   - FFmpeg-based composition with sidechain ducking (BGM + speech + SFX)

### Backend Selection

| Backend | Image | Video | Notes |
|---|---|---|---|
| ComfyUI (local) | Workflow-based (t2i_scene_api.json) | Workflow-based (i2v_video_api.json) | Requires local ComfyUI instance |
| Agnes AI (cloud) | `agnes-image-2.1-flash` (configurable) | `agnes-video-v2.0` (configurable) | Requires API key |

### Task Queue
Background worker processes tasks every 5 seconds:
- `character_image`, `costume_image`, `scene_image`, `scene_video`, `scene_audio`, `episode_export`
- Pipeline endpoint (`POST /api/videobook/:id/pipeline`) creates all needed tasks at once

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

### Videobook Pipeline
| Method | Path | Description |
|---|---|---|
| POST | `/api/videobook` | Create videobook workspace |
| GET | `/api/videobook/:id` | Get workspace |
| PUT | `/api/videobook/:id` | Update workspace |
| DELETE | `/api/videobook/:id` | Delete workspace |
| POST | `/api/videobook/:id/import-text` | Import raw text |
| POST | `/api/videobook/:id/import-novel` | Import from novel workspace |
| POST | `/api/videobook/:id/parse-novel` | LLM novel parsing (characters + scenes) |
| POST | `/api/videobook/:id/scenes` | Add scene |
| PUT | `/api/videobook/:id/scenes/:sceneId` | Update scene |
| DELETE | `/api/videobook/:id/scenes/:sceneId` | Delete scene |
| POST | `/api/videobook/:id/scenes/split` | Split text into scenes |
| POST | `/api/videobook/:id/scenes/ai-split` | LLM scene splitting |
| POST | `/api/videobook/:id/scenes/:sceneId/ai-describe` | LLM scene description |
| POST | `/api/videobook/:id/scenes/:sceneId/ai-t2i-prompt` | LLM T2I prompt generation |
| POST | `/api/videobook/:id/scenes/:sceneId/ai-i2v-prompt` | LLM I2V prompt generation |
| POST | `/api/videobook/:id/scenes/:sceneId/ai-script` | LLM script/utterance generation |
| POST | `/api/videobook/:id/scenes/batch-two-step-storyboard` | Batch content + visual layer |
| POST | `/api/videobook/:id/scenes/:sceneId/image` | Generate scene image |
| PUT | `/api/videobook/:id/scenes/:sceneId/image` | Upload external image |
| POST | `/api/videobook/:id/scenes/batch-images` | Batch image generation |
| POST | `/api/videobook/:id/scenes/:sceneId/video` | Generate scene video |
| POST | `/api/videobook/:id/scenes/batch-videos` | Batch video generation |
| POST | `/api/videobook/:id/scenes/:sceneId/audio` | Generate scene audio |
| PUT | `/api/videobook/:id/scenes/:sceneId/audio` | Upload external audio |
| POST | `/api/videobook/:id/batch-generate-character-images` | Batch character images |
| POST | `/api/videobook/:id/characters/:charId/image` | Single character image |
| PUT | `/api/videobook/:id/characters/:characterId` | Update character |
| PUT | `/api/videobook/:id/characters/:characterId/costumes/:costumeId` | Update costume |
| POST | `/api/videobook/:id/compose-pages` | Compose comic pages |
| POST | `/api/videobook/:id/render` | Render/export (video/comic/capcut) |
| POST | `/api/videobook/:id/pipeline` | Create full pipeline tasks |
| POST | `/api/videobook/:id/tasks` | Create task |
| GET | `/api/videobook/:id/tasks` | List tasks |
| PATCH | `/api/videobook/:id/tasks/:taskId` | Update task status |
| POST | `/api/comfyui/check` | Test ComfyUI connection |
| GET | `/api/comfyui/workflows` | List available workflows |
| GET | `/api/comfyui/system-stats` | ComfyUI system stats |

### Config & Settings
| Method | Path | Description |
|---|---|---|
| GET/PUT | `/api/settings` | TTS API settings |
| GET/PUT | `/api/llm/settings` | LLM settings |
| POST | `/api/models` | Fetch available models |
| GET/PUT | `/api/tts/settings` | TTS provider settings |
| GET/PUT | `/api/comfyui/settings` | ComfyUI URL |
| GET/PUT | `/api/proxy/settings` | Proxy settings |
| GET/PUT | `/api/agnes/settings` | Agnes AI settings |
| POST | `/api/agnes/test` | Test Agnes connection |
| GET/PUT | `/api/videobook/backend` | Videobook backend selection |
| PUT | `/api/prompts` | Save prompt templates |

## Models Used

### MiMo Models
| Model | Usage |
|---|---|
| `mimo-v2.5-tts-voiceclone` | Voice cloning TTS |
| `mimo-v2.5-tts-voicedesign` | Voice design TTS |
| `mimo-v2.5-pro` | Novel AI features, text segmentation, character analysis, annotation |
| `mimo-v2-flash` | Voice style optimization |
| `mimo-v2-omni` | Character analysis from novel text |

### Agnes AI Models
| Model | Usage | Configurable |
|---|---|---|
| `agnes-image-2.1-flash` | Image generation | Yes (via settings) |
| `agnes-video-v2.0` | Video generation | Yes (via settings) |

### ComfyUI Workflows
| Workflow | Image Checkpoint | Video Checkpoint | Capabilities |
|---|---|---|---|
| `sulphur2` (LTXV) | `laowang_ARCH_MIX_V0.3.safetensors` | `sulphur_dev_fp8mixed.safetensors` | Native BGM audio, no dialogue injection |

### TTS Providers
| Provider | Models | Notes |
|---|---|---|
| MiMo | `mimo-v2.5-tts-voiceclone`, `mimo-v2.5-tts-voicedesign` | Cloud API |
| MOSS-TTS | `moss-tts`, `moss-sfx` | Local, supports SFX generation |

## Key Implementation Patterns

### Audio Transport
All audio stored as **base64 data URLs** (`data:audio/wav;base64,...`) or file paths in videobook mode.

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
- Stored in `data/settings.json` as authoritative source
- Frontend persists in localStorage for UI hydration only
- Backend reads `settings.json` on every LLM call (no per-request headers)
- Resolution: `settings.llm.apiKey` → `x-api-key` header → `settings.apiKey` → `process.env.MIMO_API_KEY`

### Proxy Support
- `server/proxy.ts` uses undici `ProxyAgent` with caching
- Per-service opt-in via `proxy.applyTo` (llm, image, video, tts)
- All external calls go through `fetchWithProxy()` when proxy is enabled for that service

### Videobook Background Processing
- In-memory task queue (`server/services/task-queue.ts`)
- Worker polls every 5 seconds for pending tasks
- Task types: character_image, costume_image, scene_image, scene_video, scene_audio, episode_export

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
- **Backend**: Express 5 + TypeScript + multer + dotenv + undici (proxy)
- **Desktop**: Electron 41 + electron-builder 26
- **Module System**: ESM (`"type": "module"`)
- **Target**: ES2022, Node 22
