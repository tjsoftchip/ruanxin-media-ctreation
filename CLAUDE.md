# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

MiMo Audio Workstation (铸光音频工作站) — a visual node-based audio workstation for voice cloning and voice design using the Xiaomi MiMo TTS API. The application supports two major workflow modes:

1. **Board (画板)** — React Flow canvas where users wire reference audio, voice style instructions, text prompts, and TTS nodes to generate cloned/designed audio.
2. **Audiobook (有声书)** — Novel-to-audiobook pipeline: text segmentation → character analysis → voice generation → annotation → batch TTS synthesis.

The UI is entirely in Chinese. The project is a monolithic full-stack TypeScript app with only **3 source files** plus the Electron wrapper.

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

## Architecture

### Source Files

| File | Lines | Role |
|---|---|---|
| `src/App.tsx` | ~3400 | Entire React frontend: 7 custom node types, workspace management, audiobook console, audio recording/playback, stash panel, auto-save |
| `server/index.ts` | ~3050 | Express 5 API server: TTS proxying, workspace CRUD, AI text optimization, smart workspace generation, audiobook pipeline |
| `electron/main.cjs` | ~80 | Electron main process: starts server on dynamic port, loads in BrowserWindow |

### Project Structure

```
mimo-tts-studio/
├── src/
│   ├── App.tsx          # Frontend monolith (all React code)
│   ├── main.tsx         # React entry point (StrictMode + createRoot)
│   └── styles.css       # All CSS (~1670 lines, dark theme with gold accents)
├── server/
│   └── index.ts         # Backend monolith (all Express routes + business logic)
├── electron/
│   └── main.cjs         # Electron main process
├── data/                # Runtime data directory (gitignored)
│   ├── workspaces/      # Individual workspace JSON files
│   │   ├── index.json   # Workspace index (activeWorkspaceId + summaries)
│   │   └── {id}.json    # Per-workspace data
│   └── settings.json    # API key/endpoint persistence
├── build/server/        # esbuild-bundled server (gitignored)
├── dist/                # Vite frontend build (gitignored)
├── release/             # Electron-builder output (gitignored)
├── .env.example
├── package.json
├── vite.config.ts
├── tsconfig.json
└── tsconfig.server.json
```

### Data Flow

```
User Browser (React)
    │
    │  /api/* (proxied by Vite in dev, or served by Express in prod)
    ▼
Express 5 Server (:3001)
    │
    │  api-key header → forwarded to MiMo API
    ▼
api.xiaomimimo.com/v1/chat/completions
    │
    │  Returns base64-encoded WAV audio in JSON response
    ▼
Back to client as data:audio/wav;base64,... URLs
```

## Two Workspace Types

### 1. Board Workspace (`type: "board"`)

The original node-graph workspace. Data model:

```typescript
type StoredBoardWorkspace = {
  id: string; type: "board"; name: string;
  createdAt: string; updatedAt: string;
  nodes: StudioNode[];      // React Flow nodes
  edges: StudioEdge[];      // React Flow edges
  stashItems: StashItem[];  // Saved audio artifacts
  viewport?: unknown;        // Canvas viewport state
};
```

### 2. Audiobook Workspace (`type: "audiobook"`)

A structured pipeline for novel-to-audiobook production:

```typescript
type StoredAudiobookWorkspace = {
  id: string; type: "audiobook"; name: string;
  activeChapterId: string;
  novelText: string;           // Current chapter text
  characterHints: string;      // User-provided character descriptions
  characters: AudiobookCharacter[];  // Voice library
  segments: AudiobookSegment[];      // Text segments
  products: AudiobookProduct[];      // Generated audio products
  phase: "character-creation" | "annotation" | "generation";
  chapters: AudiobookChapter[];      // Multi-chapter support
};
```

The `phase` field controls which stage is active. The workspace top-level `novelText`, `segments`, `products`, and `phase` are synced from the active chapter via `syncAudiobookWorkspaceFromChapter()`.

## Node Types (Board Mode)

7 custom React Flow node types, all defined in `src/App.tsx`:

| Node | Type Key | Handles | Description |
|---|---|---|---|
| Reference Audio | `referenceAudio` | source: `audio` | Upload/record voice sample. Supports file upload and in-browser recording with Web Audio API WAV conversion. |
| Voice Style | `voiceStyle` | source: `style` | Director text for emotion/expression. Has AI optimize button that calls `/api/voice-style/optimize`. |
| Prompt | `prompt` | source: `text` | Text content to synthesize. Multiple prompt nodes can connect to one TTS node for batch generation. |
| Voice Clone | `voiceClone` | targets: `voice`, `instruction`, `text`; source: `output` | Main TTS node. Resolves inputs from connected nodes via `resolveCloneInputs()`. Calls `/api/tts/voiceclone` with multipart form data. Supports multiple prompt inputs → multiple artifact outputs. |
| Voice Design | `voiceDesign` | target: `text`; source: `output` | TTS with designed voice (no reference audio). Has AI polish button that calls `/api/voice-design/optimize`. Calls `/api/tts/voicedesign`. |
| Artifact | `artifact` | target: `artifact`; source: `audio` | Output node with audio player, download button, and stash button. Created automatically when TTS nodes generate audio. |
| Comment | `comment` | none | Free-text note on canvas (dashed border, no handles). |

### Node Callback Hydration Pattern

Node data contains callback functions (`onPatch`, `onDelete`, `onRunClone`, etc.) that are NOT serialized. Before passing nodes to React Flow, callbacks are hydrated via `useMemo`:

```typescript
const nodeCallbacks = useMemo(() => ({
  onPatch: patchNode, onDelete: deleteNode, onRunClone: runVoiceClone, ...
}), [nodes, edges, apiKey, stashItems]);

const hydratedNodes = useMemo(() =>
  nodes.map(node => ({ ...node, data: { ...node.data, ...nodeCallbacks } })),
  [nodes, nodeCallbacks]
);
```

Before saving, callbacks are stripped via `stripNodeCallbacks()`.

### Input Resolution for TTS Nodes

`resolveCloneInputs()` looks at incoming edges to find connected nodes:
- `voice` handle → `referenceAudio` node's `audio` data, or chained `artifact` node output
- `instruction` handle → `voiceStyle` node's `text`
- `text` handle → `prompt` node's `text`

Multiple prompt nodes connected to the same TTS node trigger batch generation (one artifact per text input).

## Audiobook Pipeline

The audiobook workflow has three phases:

### Phase 1: Character Creation

1. **Text Segmentation** — `POST /api/audiobook` calls `segmentAudiobookText()` which sends the novel text to `mimo-v2.5-pro` with strict segmentation rules (one speaker per segment, separate narration from dialogue).
2. **Character Analysis** — `POST /api/audiobook/:id/characters/analyze` sends novel text to `mimo-v2-omni` to identify characters, generate personalities and voice descriptions. Matches against user-provided `characterHints`.
3. **Voice Generation** — `POST /api/audiobook/:id/characters/:charId/voice` generates a character's voice:
   - If `voiceMode === "cloned"` with reference audio → uses reference directly
   - If `voiceMode === "designed"` → optimizes voice description → generates a test sentence → calls `/api/tts/voicedesign`
   - Voice sample text is auto-generated based on character context from the novel
4. **Manual Character Creation** — `POST /api/audiobook/:id/characters` supports manual creation with optional reference audio upload.

### Phase 2: Annotation

`POST /api/audiobook/:id/annotate` sends all segments + character list to `mimo-v2.5-pro` for:
- Role identification (which character speaks each segment)
- Emotion/delivery direction (8-24 characters, includes emotion, speed, atmosphere)

Segments can also be manually edited via `PUT /api/audiobook/:id/segments/:segId`.

### Phase 3: Generation

`POST /api/audiobook/:id/generate`:
1. Creates `AudiobookProduct` entries for each segment
2. Starts background batch generation (`generateAudiobookProductsInBatches`, 20 concurrent)
3. For each product, calls `synthesizeAudiobookProduct()` which:
   - Looks up the character's `voiceDataUrl` from the voice library
   - Calls `mimo-v2.5-tts-voiceclone` with the character's voice as reference
   - Uses segment emotion as instruction, segment text as content
   - Timeout: 60 seconds per product
4. Frontend polls every 1.5s (up to 240 attempts) for completion

### Chapter Management

Multiple chapters supported per audiobook workspace:
- `POST /api/audiobook/:id/chapters` — add chapter with text segmentation
- `PUT /api/audiobook/:id/chapters/:chapterId` — update chapter (auto re-segments if text changed)
- `POST /api/audiobook/:id/chapters/:chapterId/activate` — switch active chapter

Switching chapters syncs the workspace state from the new active chapter.

## Backend API Endpoints

### TTS & AI
| Method | Path | Description |
|---|---|---|
| POST | `/api/tts/voiceclone` | Voice cloning (multipart, audio file + text + instruction) → `mimo-v2.5-tts-voiceclone` |
| POST | `/api/tts/voicedesign` | Voice design synthesis (JSON: voiceDescription + text) → `mimo-v2.5-tts-voicedesign` |
| POST | `/api/voice-style/optimize` | AI optimize voice style text → `mimo-v2-flash` |
| POST | `/api/voice-design/optimize` | AI polish voice design description → `mimo-v2.5-pro` |

### Workspace CRUD
| Method | Path | Description |
|---|---|---|
| GET | `/api/workspaces` | List all workspaces (summaries with counts) |
| GET | `/api/workspaces/:id` | Get full workspace by ID |
| POST | `/api/workspaces` | Create blank board workspace |
| POST | `/api/workspaces/smart` | AI-generated smart workspace (multipart with optional audio) |
| PUT | `/api/workspaces/:id` | Update workspace (auto-save, handles both types) |
| DELETE | `/api/workspaces/:id` | Delete workspace |

### Audiobook Pipeline
| Method | Path | Description |
|---|---|---|
| POST | `/api/audiobook` | Create audiobook workspace (segments text via AI) |
| POST | `/api/audiobook/:id/chapters` | Add new chapter |
| PUT | `/api/audiobook/:id/chapters/:chapterId` | Update chapter |
| POST | `/api/audiobook/:id/chapters/:chapterId/activate` | Switch active chapter |
| POST | `/api/audiobook/:id/characters` | Create character (multipart, optional reference audio) |
| PUT | `/api/audiobook/:id/characters/:charId` | Update character |
| POST | `/api/audiobook/:id/characters/analyze` | AI analyze characters from novel |
| POST | `/api/audiobook/:id/characters/:charId/voice` | Generate character voice |
| DELETE | `/api/audiobook/:id/characters/:charId/voice` | Delete character voice |
| POST | `/api/audiobook/:id/annotate` | AI auto-annotate segments |
| PUT | `/api/audiobook/:id/segments/:segId` | Manual segment edit |
| POST | `/api/audiobook/:id/generate` | Batch generate all products |
| POST | `/api/audiobook/:id/products/:productId/retry` | Retry single product |

### Config
| Method | Path | Description |
|---|---|---|
| GET | `/api/status` | Server status (API key configured, audio limits) |
| GET | `/api/settings` | Read API settings |
| PUT | `/api/settings` | Save API settings to `data/settings.json` |

### MiMo Models Used

| Model | Usage |
|---|---|
| `mimo-v2.5-tts-voiceclone` | Voice cloning TTS |
| `mimo-v2.5-tts-voicedesign` | Voice design TTS |
| `mimo-v2.5-pro` | Smart workspace planning, voice design optimization, text segmentation, character analysis, annotation |
| `mimo-v2-flash` | Voice style optimization (fast/cheap) |
| `mimo-v2-omni` | Character analysis from novel text |

### API Key Resolution

API key can come from three sources (priority order):
1. `X-API-Key` request header (set by frontend from localStorage or server-persisted settings)
2. `MIMO_API_KEY` environment variable

Same pattern applies to `X-API-Endpoint` / default endpoint.

## Key Implementation Patterns

### Audio Transport
All audio is stored and transmitted as **base64 data URLs** (`data:audio/wav;base64,...`) throughout:
- Workspace JSON (reference audio, generated artifacts)
- API request/response bodies
- Stash items

### Workspace Persistence

**Storage format**: Each workspace is a separate JSON file under `data/workspaces/{id}.json`, with an `index.json` for quick listing.

**Atomic writes**: Uses `write-to-.tmp-then-rename` pattern (`writeJsonFile()`) to prevent corruption.

**Migration**: Automatic migration from old single-file `data/workspaces.json` to the new per-file structure on first read.

**Serialization queue**: All writes are serialized through `workspaceWriteQueue` (Promise chain) to prevent concurrent write corruption:
```typescript
let workspaceWriteQueue: Promise<void> = Promise.resolve();
async function writeWorkspaceStore(store) {
  const op = workspaceWriteQueue.then(() => writeWorkspaceStoreNow(store));
  workspaceWriteQueue = op.catch(() => undefined);
  return op;
}
```

### Auto-Save (Frontend)

- **Board mode**: 30-second debounce on `nodes` + `edges` + `stashItems` changes
- **Audiobook mode**: 30-second debounce on audiobook state fields
- Monitored via `autoSaveKey` computed from serialized state, watched by `useEffect`
- On save, board nodes are stripped of callbacks before sending to server

### Audio Recording (Browser)

`ReferenceAudioNode` and the smart workspace dialog both support in-browser recording:
1. `navigator.mediaDevices.getUserMedia({ audio: true })` → `MediaRecorder`
2. Preferred MIME: `audio/webm;codecs=opus` > `audio/webm` > `audio/mp4`
3. On stop → decode via `AudioContext.decodeAudioData()` → re-encode to WAV (PCM 16-bit) via `encodeAudioBufferToWav()`
4. WAV Blob → `FileReader.readAsDataURL()` → base64 data URL stored in node

### MIME Type Detection

`resolveVoiceMimeType()` / `detectAudioContainer()` on the server side uses magic bytes:
- `RIFF....WAVE` → `audio/wav`
- `ID3` or `0xFF 0xE0` → `audio/mp3`
- `....ftyp` → `audio/m4a`

### Edge Deletion

Custom `DeletableEdge` component renders an invisible hover path (stroke-width: 18) for easy clicking, and shows a delete (×) button on hover via `EdgeLabelRenderer`.

### Frontend State Management

No external state library. All state is managed with React `useState` / `useRef` in the `StudioApp` component:
- `nodes` / `edges` — React Flow state (via `useNodesState` / `useEdgesState`)
- `activeWorkspace` — current loaded workspace
- `workspaces` — workspace index list
- `apiKey` / `apiEndpoint` — persisted in localStorage + server
- Sub-components (e.g., `AudiobookConsole`) receive state as props and call parent callbacks

## Electron Integration

`electron/main.cjs`:
1. Sets `MIMO_NO_AUTO_LISTEN=1` (prevents auto-start in server module)
2. Sets `MIMO_DATA_DIR` to `app.getPath("userData")` (persists data in user's app data)
3. Sets `MIMO_STATIC_DIR` to built frontend assets
4. `require()`s the built server CJS bundle
5. Calls `startServer(0, "127.0.0.1")` for a dynamic port
6. Creates `BrowserWindow` pointing to `http://127.0.0.1:{port}`
7. Closes server on `before-quit`

## Build Outputs

| Directory | Content | Build Step |
|---|---|---|
| `dist/` | Vite frontend build (static HTML/JS/CSS) | `vite build` |
| `build/server/index.cjs` | esbuild-bundled Express server (CJS, Node 22) | `esbuild` |
| `release/` | Electron-builder NSIS installer | `electron-builder --win` |

## Tech Stack

- **Frontend**: React 19 + TypeScript + Vite 7 + @xyflow/react 12 + Lucide React + JSZip
- **Backend**: Express 5 + TypeScript + multer (memory storage) + dotenv
- **Desktop**: Electron 41 + electron-builder 26
- **Dev**: tsx (TypeScript execution), concurrently (parallel dev servers)
- **Module System**: ESM (`"type": "module"` in package.json)
- **Target**: ES2022, Node 22