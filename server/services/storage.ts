import { mkdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import type {
  ApiSettings, StoredSettings, StoredPromptTemplate,
  AudiobookCharacter, AudiobookChapter, AudiobookProduct, AudiobookSegment,
  StoredBoardWorkspace, StoredAudiobookWorkspace, StoredNovelWorkspace,
  NovelCharacter, NovelSegment, NovelChapter, NarratorStyle,
  StoredWorkspace, WorkspaceStore, WorkspaceIndexItem, WorkspaceIndex, LlmSettings,
  NovelProject, VideobookScene, VideobookCharacter, VideobookShot, VideobookEpisode, VideobookCostume, VideobookAudioSource, VideobookStatus, VideobookUtterance, StoredVideobookWorkspace,
} from "../types.js";
import { writeJsonFile, delay, createId, normalizeWorkspaceName } from "./fs.js";

// ====== 路径常量 ======

export const dataDir = path.resolve(process.env.MIMO_DATA_DIR || path.join(process.cwd(), "data"));
export const workspacesDir = path.join(dataDir, "workspaces");
export const audioFilesDir = path.join(dataDir, "audio");
export const workspaceFilePath = path.join(dataDir, "workspaces.json");
export const settingsFilePath = path.join(dataDir, "settings.json");

export const DEFAULT_LLM_BASE_URL = "https://api.xiaomimimo.com/v1";
export const DEFAULT_LLM_MODEL = "mimo-v2.5-pro";

// ====== 写入队列 ======

let workspaceWriteQueue: Promise<void> = Promise.resolve();

// ====== 工作区存储 ======

function parseFirstJsonObject(raw: string): unknown | null {
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = 0; index < raw.length; index += 1) {
    const char = raw[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === "\"") {
        inString = false;
      }
      continue;
    }
    if (char === "\"") {
      inString = true;
      continue;
    }
    if (char === "{") {
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(raw.slice(0, index + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

export function parseWorkspaceStore(raw: string): { activeWorkspaceId?: string | null; workspaces?: Record<string, unknown>[] } {
  try {
    return JSON.parse(raw);
  } catch (error) {
    const recovered = parseFirstJsonObject(raw);
    if (recovered) {
      return recovered as { activeWorkspaceId?: string | null; workspaces?: Record<string, unknown>[] };
    }
    throw error;
  }
}

export function createAudiobookNarrator(now = new Date().toISOString()): AudiobookCharacter {
  void now;
  return {
    id: createId("narrator"),
    name: "旁白",
    roleType: "narrator",
    aliases: ["叙述者", "Narrator"],
    voiceSource: "manualDesign",
    voiceMode: "designed",
    isSystem: true,
    isVoiceLocked: false,
    gender: "",
    age: "",
    voiceTraits: "自然、清晰的中文旁白音色，适合长篇叙述。",
    personality: "负责小说叙述、场景描写和人物动作说明，表达稳定清晰。",
    voiceDescription: "自然、清晰的中文旁白音色，声音稳定耐听，适合长篇小说叙述。",
    voiceSampleText: undefined,
    voiceDataUrl: null,
    voiceStatus: "pending"
  };
}

export function normalizeAudiobookCharacter(raw: Partial<AudiobookCharacter> & Record<string, unknown>): AudiobookCharacter {
  const name = String(raw.name || "").trim() || "未命名角色";
  const roleType = raw.roleType === "narrator" || raw.roleType === "protagonist" || raw.roleType === "supporting" || raw.roleType === "custom"
    ? raw.roleType
    : name === "旁白"
      ? "narrator"
      : "supporting";
  const voiceSource = raw.voiceSource === "manualDesign" || raw.voiceSource === "manualClone" || raw.voiceSource === "analysis"
    ? raw.voiceSource
    : roleType === "narrator"
      ? "manualDesign"
      : "analysis";
  const voiceMode = raw.voiceMode === "cloned" || raw.voiceMode === "designed"
    ? raw.voiceMode
    : raw.referenceAudioDataUrl
      ? "cloned"
      : "designed";
  const voiceStatus = raw.voiceStatus === "generating" || raw.voiceStatus === "ready" || raw.voiceStatus === "error"
    ? raw.voiceStatus
    : raw.voiceDataUrl
      ? "ready"
      : "pending";

  return {
    id: String(raw.id || createId(roleType === "narrator" ? "narrator" : "char")),
    name,
    roleType,
    aliases: Array.isArray(raw.aliases) ? raw.aliases.map((item) => String(item).trim()).filter(Boolean) : [],
    voiceSource,
    voiceMode,
    isSystem: Boolean(raw.isSystem || roleType === "narrator"),
    isVoiceLocked: Boolean(raw.isVoiceLocked),
    gender: String(raw.gender || ""),
    age: String(raw.age || ""),
    voiceTraits: String(raw.voiceTraits || ""),
    personality: String(raw.personality || ""),
    voiceDescription: String(raw.voiceDescription || (roleType === "narrator" ? "自然、清晰的中文旁白音色，声音稳定耐听，适合长篇小说叙述。" : "")),
    voiceSampleText: typeof raw.voiceSampleText === "string" ? raw.voiceSampleText : undefined,
    voiceDataUrl: typeof raw.voiceDataUrl === "string" ? raw.voiceDataUrl : null,
    voiceStatus,
    voiceError: typeof raw.voiceError === "string" ? raw.voiceError : undefined,
    referenceAudioDataUrl: typeof raw.referenceAudioDataUrl === "string" ? raw.referenceAudioDataUrl : undefined,
    referenceAudioFileName: typeof raw.referenceAudioFileName === "string" ? raw.referenceAudioFileName : undefined,
    referenceAudioMimeType: typeof raw.referenceAudioMimeType === "string" ? raw.referenceAudioMimeType : undefined
  };
}

export function ensureNarratorCharacter(characters: AudiobookCharacter[]): AudiobookCharacter[] {
  const normalized = characters.map((item) => normalizeAudiobookCharacter(item));
  if (normalized.some((item) => item.roleType === "narrator" || item.name === "旁白")) {
    return normalized.map((item) => item.roleType === "narrator" || item.name === "旁白"
      ? { ...item, name: "旁白", roleType: "narrator", isSystem: true }
      : item);
  }
  return [createAudiobookNarrator(), ...normalized];
}

export function normalizeAudiobookChapter(raw: Partial<AudiobookChapter> & Record<string, unknown>, fallbackTitle: string): AudiobookChapter {
  const now = new Date().toISOString();
  return {
    id: String(raw.id || createId("chapter")),
    title: String(raw.title || fallbackTitle || "未命名章节"),
    novelText: String(raw.novelText || ""),
    characterHints: String(raw.characterHints || ""),
    segments: Array.isArray(raw.segments) ? raw.segments as AudiobookSegment[] : [],
    products: Array.isArray(raw.products) ? raw.products as AudiobookProduct[] : [],
    phase: (raw.phase as AudiobookChapter["phase"]) || "character-creation",
    createdAt: String(raw.createdAt || now),
    updatedAt: String(raw.updatedAt || now)
  };
}

// Import needed for type assertions in normalizeAudiobookChapter
export function getActiveAudiobookChapter(workspace: StoredAudiobookWorkspace): AudiobookChapter {
  let chapter = workspace.chapters.find((item) => item.id === workspace.activeChapterId);
  if (!chapter) {
    chapter = workspace.chapters[0];
    workspace.activeChapterId = chapter.id;
  }
  syncAudiobookWorkspaceFromChapter(workspace, chapter);
  return chapter;
}

export function syncAudiobookWorkspaceFromChapter(workspace: StoredAudiobookWorkspace, chapter = getActiveAudiobookChapterUnsafe(workspace)): void {
  if (!chapter) return;
  workspace.activeChapterId = chapter.id;
  workspace.novelText = chapter.novelText;
  workspace.characterHints = chapter.characterHints;
  workspace.segments = chapter.segments;
  workspace.products = chapter.products;
  workspace.phase = chapter.phase;
}

function getActiveAudiobookChapterUnsafe(workspace: StoredAudiobookWorkspace): AudiobookChapter | undefined {
  return workspace.chapters.find((item) => item.id === workspace.activeChapterId) ?? workspace.chapters[0];
}

export function findAudiobookCharacterByNameOrAlias(workspace: StoredAudiobookWorkspace, name: string): AudiobookCharacter | undefined {
  const normalizedName = name.trim();
  if (!normalizedName) return undefined;
  return workspace.characters.find((character) =>
    character.name === normalizedName || character.aliases.some((alias) => alias === normalizedName)
  );
}

export function normalizeStoredWorkspace(raw: Record<string, unknown>): StoredWorkspace {
  const type = (raw.type as string) || "board";

  if (type === "novel") {
    const np = (raw.novelProject || raw) as Record<string, unknown>;
    const now = new Date().toISOString();
    const novelProject = {
      ...np,
      id: String(np.id || raw.id || createId("novel")),
      title: String(np.title || raw.name || "未命名小说"),
      type: "novel" as const,
      inspiration: String(np.inspiration || ""),
      intro: String(np.intro || ""),
      characters: Array.isArray(np.characters) ? np.characters as NovelCharacter[] : [],
      outline: String(np.outline || ""),
      chapters: Array.isArray(np.chapters) ? np.chapters as NovelChapter[] : [],
      virtualChapters: Array.isArray(np.virtualChapters) ? np.virtualChapters as NovelChapter[] : [],
      knowledge: Array.isArray(np.knowledge) ? np.knowledge as NovelProject['knowledge'] : [],
      narratorStyle: np.narratorStyle as NarratorStyle | undefined,
      segments: Array.isArray(np.segments) ? np.segments as NovelSegment[] : undefined,
      createdAt: String(np.createdAt || raw.createdAt || now),
      updatedAt: String(np.updatedAt || raw.updatedAt || now)
    };
    return {
      id: String(raw.id || novelProject.id),
      type: "novel",
      name: String(raw.name || novelProject.title),
      createdAt: String(raw.createdAt || now),
      updatedAt: String(raw.updatedAt || now),
      novelProject
    };
  }

  if (type === "audiobook") {
    const chapters = Array.isArray(raw.chapters) && raw.chapters.length > 0
      ? raw.chapters.map((item, index) => normalizeAudiobookChapter(item as Record<string, unknown>, `章节 ${index + 1}`))
      : [
          normalizeAudiobookChapter({
            id: "chapter-legacy",
            title: "章节 1",
            novelText: String(raw.novelText || ""),
            characterHints: String(raw.characterHints || ""),
            segments: Array.isArray(raw.segments) ? raw.segments as AudiobookSegment[] : [],
            products: Array.isArray(raw.products) ? raw.products as AudiobookProduct[] : [],
            phase: raw.phase === "annotation" || raw.phase === "generation" ? raw.phase : "character-creation",
            createdAt: String(raw.createdAt || ""),
            updatedAt: String(raw.updatedAt || "")
          }, "章节 1")
        ];
    const activeChapterId = String(raw.activeChapterId || chapters[0]?.id || "");
    const activeChapter = chapters.find((chapter) => chapter.id === activeChapterId) ?? chapters[0];
    const characters = ensureNarratorCharacter(Array.isArray(raw.characters) ? raw.characters as AudiobookCharacter[] : []);
    return {
      id: String(raw.id || ""),
      type: "audiobook",
      name: String(raw.name || ""),
      createdAt: String(raw.createdAt || ""),
      updatedAt: String(raw.updatedAt || ""),
      activeChapterId: activeChapter.id,
      novelText: activeChapter.novelText,
      characterHints: activeChapter.characterHints,
      characters,
      segments: activeChapter.segments,
      products: activeChapter.products,
      phase: activeChapter.phase,
      chapters
    };
  }

function normalizeVideobookScene(s: Partial<VideobookScene>): VideobookScene {
  return {
    id: s.id || `scene-${Date.now().toString(36)}`,
    order: typeof s.order === "number" ? s.order : 0,
    episodeId: s.episodeId || undefined,
    title: s.title || "",
    scenePrompt: s.scenePrompt || "",
    novelText: s.novelText || undefined,
    cameraDirection: s.cameraDirection || undefined,
    characterIds: Array.isArray(s.characterIds) ? s.characterIds : [],
    characterEntries: Array.isArray(s.characterEntries) ? s.characterEntries : undefined,
    imagePrompt: s.imagePrompt || undefined,
    videoPrompt: s.videoPrompt || undefined,
    imageStatus: (s.imageStatus as VideobookScene["imageStatus"]) || "pending",
    imageUrl: s.imageUrl || null,
    imageSource: s.imageSource || null,
    imageError: s.imageError || undefined,
    firstFrameUrl: s.firstFrameUrl || undefined,
    lastFrameUrl: s.lastFrameUrl || undefined,
    videoStatus: (s.videoStatus as VideobookScene["videoStatus"]) || "pending",
    videoUrl: s.videoUrl || null,
    videoDuration: typeof s.videoDuration === "number" ? s.videoDuration : undefined,
    videoError: s.videoError || undefined,
    audioSource: s.audioSource || undefined,
    audioStatus: (s.audioStatus as VideobookScene["audioStatus"]) || "pending",
    audioUrl: s.audioUrl || null,
    audioDuration: typeof s.audioDuration === "number" ? s.audioDuration : undefined,
    panelLayout: s.panelLayout || undefined,
    transition: s.transition || undefined,
    shots: Array.isArray(s.shots) ? s.shots as VideobookShot[] : undefined,
    utterances: Array.isArray(s.utterances) ? s.utterances as VideobookUtterance[] : undefined,
  isStale: s.isStale || undefined,
  };
}

function normalizeVideobookCharacter(c: Partial<VideobookCharacter>): VideobookCharacter {
  return {
    id: c.id || "",
    name: c.name || "",
    imageUrl: c.imageUrl || undefined,
    imagePrompt: c.imagePrompt || undefined,
    description: c.description || undefined,
    visualHint: c.visualHint || undefined,
    referenceImageHistory: Array.isArray(c.referenceImageHistory) ? c.referenceImageHistory : undefined,
    voiceSource: c.voiceSource || undefined,
    voiceDescription: c.voiceDescription || undefined,
    referenceAudioUrl: c.referenceAudioUrl || undefined,
    voiceSampleUrl: c.voiceSampleUrl || undefined,
    voiceStatus: c.voiceStatus || undefined,
    costumes: Array.isArray(c.costumes) ? c.costumes as VideobookCostume[] : undefined,
    imageStatus: c.imageStatus || undefined,
    imageError: c.imageError || undefined,
    isStale: c.isStale || undefined,
  };
}

  if (type === "videobook") {
    const now = new Date().toISOString();
    const scenes: VideobookScene[] = Array.isArray(raw.scenes)
      ? (raw.scenes as VideobookScene[]).map((s) => normalizeVideobookScene(s))
      : [];
    const characters: VideobookCharacter[] = Array.isArray(raw.characters)
      ? (raw.characters as VideobookCharacter[]).map((c) => normalizeVideobookCharacter(c))
      : [];
    const oldAudioSource = raw.audioSource as string;
    let defaultAudioSource: VideobookAudioSource = "tts";
    if (oldAudioSource === "comfyui") defaultAudioSource = "video-embedded";
    else if (oldAudioSource === "none") defaultAudioSource = "none";
    else if (oldAudioSource === "video-embedded" || oldAudioSource === "tts") defaultAudioSource = oldAudioSource as VideobookAudioSource;
    return {
      id: String(raw.id || createId("videobook")),
      type: "videobook",
      name: String(raw.name || "未命名漫剧"),
      sourceType: (raw.sourceType as StoredVideobookWorkspace["sourceType"]) || null,
      sourceWorkspaceId: typeof raw.sourceWorkspaceId === "string" ? raw.sourceWorkspaceId : null,
      scenes,
      characters,
      episodes: Array.isArray(raw.episodes) ? raw.episodes as VideobookEpisode[] : undefined,
      defaultAudioSource,
      comfyuiUrl: typeof raw.comfyuiUrl === "string" ? raw.comfyuiUrl : "http://127.0.0.1:8188",
      workflowId: typeof raw.workflowId === "string" ? raw.workflowId : undefined,
      enableSfx: raw.enableSfx === true,
      status: (raw.status as VideobookStatus) || "scenes",
      episodeCount: typeof raw.episodeCount === "number" ? raw.episodeCount : undefined,
      currentEpisode: typeof raw.currentEpisode === "number" ? raw.currentEpisode : undefined,
      generationMode: (raw.generationMode as "keyframe" | "reference") || undefined,
      createdAt: String(raw.createdAt || now),
      updatedAt: String(raw.updatedAt || now),
    };
  }

  return {
    id: String(raw.id || ""),
    type: "board",
    name: String(raw.name || ""),
    createdAt: String(raw.createdAt || ""),
    updatedAt: String(raw.updatedAt || ""),
    nodes: Array.isArray(raw.nodes) ? raw.nodes : [],
    edges: Array.isArray(raw.edges) ? raw.edges : [],
    stashItems: Array.isArray(raw.stashItems) ? raw.stashItems : [],
    viewport: raw.viewport
  };
}

export function buildWorkspaceIndexItem(workspace: StoredWorkspace): WorkspaceIndexItem {
  const base = {
    id: workspace.id,
    type: workspace.type,
    name: workspace.name,
    createdAt: workspace.createdAt,
    updatedAt: workspace.updatedAt
  };
  if (workspace.type === "audiobook") {
    return {
      ...base,
      characterCount: workspace.characters.length,
      segmentCount: workspace.segments.length,
      phase: workspace.phase
    };
  }
  if (workspace.type === "novel") {
    const np = workspace.novelProject;
    return {
      ...base,
      characterCount: np.characters.length,
      chapterCount: np.chapters.length,
      wordCount: np.chapters.reduce((sum, ch) => sum + ch.content.length, 0)
    };
  }
  if (workspace.type === "videobook") {
    return {
      ...base,
      characterCount: workspace.characters.length,
      sceneCount: workspace.scenes.length,
      chapterCount: workspace.episodes?.length || workspace.episodeCount,
      phase: workspace.status
    };
  }
  return {
    ...base,
    nodeCount: workspace.nodes.length,
    edgeCount: workspace.edges.length,
    stashCount: workspace.stashItems.length
  };
}

export async function readSingleWorkspace(workspaceId: string): Promise<StoredWorkspace> {
  const filePath = path.join(workspacesDir, `${workspaceId}.json`);
  const raw = await readFile(filePath, "utf-8");
  return normalizeStoredWorkspace(JSON.parse(raw));
}

export async function writeSingleWorkspaceNow(workspace: StoredWorkspace): Promise<void> {
  const filePath = path.join(workspacesDir, `${workspace.id}.json`);
  await writeJsonFile(filePath, workspace);
}

export async function writeSingleWorkspaceAndUpdateIndex(workspace: StoredWorkspace): Promise<void> {
  await writeSingleWorkspaceNow(workspace);
  await updateIndexForWorkspace(workspace);
}

export async function addWorkspaceToIndex(workspace: StoredWorkspace): Promise<void> {
  await writeSingleWorkspaceNow(workspace);
  const indexPath = path.join(workspacesDir, "index.json");
  let index: WorkspaceIndex;
  try {
    const raw = await readFile(indexPath, "utf-8");
    index = JSON.parse(raw) as WorkspaceIndex;
  } catch {
    index = { activeWorkspaceId: null, workspaces: [] };
  }
  const item = buildWorkspaceIndexItem(workspace);
  index.workspaces.unshift(item);
  index.activeWorkspaceId = workspace.id;
  await writeJsonFile(indexPath, index);
}

export async function updateIndexForWorkspace(workspace: StoredWorkspace): Promise<void> {
  const indexPath = path.join(workspacesDir, "index.json");
  let index: WorkspaceIndex;
  try {
    const raw = await readFile(indexPath, "utf-8");
    index = JSON.parse(raw) as WorkspaceIndex;
  } catch {
    index = { activeWorkspaceId: workspace.id, workspaces: [] };
  }
  const item = buildWorkspaceIndexItem(workspace);
  const existingIdx = index.workspaces.findIndex((w) => w.id === workspace.id);
  if (existingIdx >= 0) {
    index.workspaces[existingIdx] = item;
  } else {
    index.workspaces.unshift(item);
  }
  index.activeWorkspaceId = workspace.id;
  await writeJsonFile(indexPath, index);
}

export async function removeWorkspaceFromIndex(workspaceId: string): Promise<void> {
  const indexPath = path.join(workspacesDir, "index.json");
  let index: WorkspaceIndex;
  try {
    const raw = await readFile(indexPath, "utf-8");
    index = JSON.parse(raw) as WorkspaceIndex;
  } catch {
    return;
  }
  index.workspaces = index.workspaces.filter((w) => w.id !== workspaceId);
  if (index.activeWorkspaceId === workspaceId) {
    index.activeWorkspaceId = index.workspaces[0]?.id ?? null;
  }
  await writeJsonFile(indexPath, index);
  const filePath = path.join(workspacesDir, `${workspaceId}.json`);
  await rm(filePath, { force: true }).catch(() => undefined);
}

// ====== 工作区存储（全量读写） ======

export async function readWorkspaceStore(): Promise<WorkspaceStore> {
  await workspaceWriteQueue;
  return readWorkspaceStoreNow();
}

async function readWorkspaceStoreNow(): Promise<WorkspaceStore> {
  await mkdir(workspacesDir, { recursive: true });
  const indexPath = path.join(workspacesDir, "index.json");
  try {
    const raw = await readFile(indexPath, "utf-8");
    const index = JSON.parse(raw) as WorkspaceIndex;
    const workspaces: StoredWorkspace[] = [];
    for (const item of index.workspaces) {
      const filePath = path.join(workspacesDir, `${item.id}.json`);
      try {
        const content = await readFile(filePath, "utf-8");
        workspaces.push(normalizeStoredWorkspace(JSON.parse(content)));
      } catch (error) {
        const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
        if (code === "ENOENT") {
          console.warn(`Workspace file not found: ${item.id}.json, skipping`);
        } else {
          throw error;
        }
      }
    }
    return { activeWorkspaceId: index.activeWorkspaceId, workspaces };
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
    if (code !== "ENOENT") throw error;
  }
  try {
    const raw = await readFile(workspaceFilePath, "utf-8");
    const store = normalizeWorkspaceStore(parseWorkspaceStore(raw));
    await migrateToNewStorage(store);
    return store;
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
    if (code !== "ENOENT") throw error;
    const now = new Date().toISOString();
    const initial: StoredBoardWorkspace = {
      id: "board-initial",
      type: "board",
      name: "默认工作台",
      createdAt: now,
      updatedAt: now,
      nodes: [],
      edges: [],
      stashItems: []
    };
    const store: WorkspaceStore = {
      activeWorkspaceId: "board-initial",
      workspaces: [initial]
    };
    await migrateToNewStorage(store);
    return store;
  }
}

export async function migrateToNewStorage(store: WorkspaceStore): Promise<void> {
  await mkdir(workspacesDir, { recursive: true });
  for (const workspace of store.workspaces) {
    const filePath = path.join(workspacesDir, `${workspace.id}.json`);
    await writeJsonFile(filePath, workspace);
  }
  const index: WorkspaceIndex = {
    activeWorkspaceId: store.activeWorkspaceId,
    workspaces: store.workspaces.map((w) => ({
      id: w.id,
      type: w.type,
      name: w.name,
      createdAt: w.createdAt,
      updatedAt: w.updatedAt
    }))
  };
  await writeJsonFile(path.join(workspacesDir, "index.json"), index);
}

export async function writeWorkspaceStore(store: WorkspaceStore): Promise<void> {
  const writeOperation = workspaceWriteQueue.then(() => writeWorkspaceStoreNow(store));
  workspaceWriteQueue = writeOperation.catch(() => undefined);
  return writeOperation;
}

async function writeWorkspaceStoreNow(store: WorkspaceStore): Promise<void> {
  await mkdir(workspacesDir, { recursive: true });
  for (const workspace of store.workspaces) {
    const filePath = path.join(workspacesDir, `${workspace.id}.json`);
    await writeJsonFile(filePath, workspace);
  }
  const index: WorkspaceIndex = {
    activeWorkspaceId: store.activeWorkspaceId,
    workspaces: store.workspaces.map((w) => ({
      id: w.id,
      type: w.type,
      name: w.name,
      createdAt: w.createdAt,
      updatedAt: w.updatedAt
    }))
  };
  await writeJsonFile(path.join(workspacesDir, "index.json"), index);
}

export function normalizeWorkspaceStore(parsed: { activeWorkspaceId?: string | null; workspaces?: Record<string, unknown>[] }): WorkspaceStore {
  const workspaces = Array.isArray(parsed.workspaces) ? parsed.workspaces.map(normalizeStoredWorkspace) : [];
  return {
    activeWorkspaceId: parsed.activeWorkspaceId ?? workspaces[0]?.id ?? null,
    workspaces
  };
}

// ====== 队列化的更新操作 ======

export async function updateWorkspace(workspaceId: string, update: (workspace: StoredWorkspace) => StoredWorkspace): Promise<StoredWorkspace> {
  const operation = workspaceWriteQueue.then(async () => {
    let current: StoredWorkspace;
    try {
      current = await readSingleWorkspace(workspaceId);
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
      if (code === "ENOENT") {
        throw Object.assign(new Error("Workspace not found."), { status: 404 });
      }
      throw error;
    }
    const updated = update(current);
    await writeSingleWorkspaceAndUpdateIndex(updated);
    return updated;
  });
  workspaceWriteQueue = operation.then(() => undefined, () => undefined);
  return operation;
}

export async function updateAudiobookCharacter(
  workspaceId: string,
  characterId: string,
  update: (character: AudiobookCharacter, workspace: StoredAudiobookWorkspace) => void
): Promise<AudiobookCharacter> {
  const operation = workspaceWriteQueue.then(async () => {
    const filePath = path.join(workspacesDir, `${workspaceId}.json`);
    const raw = await readFile(filePath, "utf-8");
    const workspace = normalizeStoredWorkspace(JSON.parse(raw));
    if (workspace.type !== "audiobook") {
      throw Object.assign(new Error("Audiobook workspace not found."), { status: 404 });
    }
    const character = workspace.characters.find((c) => c.id === characterId);
    if (!character) {
      throw Object.assign(new Error("Audiobook character not found."), { status: 404 });
    }
    update(character, workspace);
    workspace.updatedAt = new Date().toISOString();
    await writeSingleWorkspaceNow(workspace);
    return { ...character };
  });
  workspaceWriteQueue = operation.then(() => undefined, () => undefined);
  return operation;
}

export async function getAudiobookCharacterSnapshot(workspaceId: string, characterId: string | null, characterName?: string): Promise<AudiobookCharacter | null> {
  const filePath = path.join(workspacesDir, `${workspaceId}.json`);
  try {
    const raw = await readFile(filePath, "utf-8");
    const workspace = normalizeStoredWorkspace(JSON.parse(raw));
    if (workspace.type !== "audiobook") return null;
    if (characterId) {
      const character = workspace.characters.find((item) => item.id === characterId);
      if (character) return { ...character };
    }
    if (characterName) {
      const normalizedName = characterName.trim();
      if (normalizedName) {
        const fallback = workspace.characters.find((item) =>
          item.name === normalizedName || item.aliases.some((alias) => alias === normalizedName)
        );
        if (fallback) return { ...fallback };
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function syncProductCharacterFromSegment(
  workspaceId: string,
  product: { segmentId: string; characterId: string | null; characterName: string }
): Promise<{ characterId: string | null; characterName: string }> {
  try {
    const filePath = path.join(workspacesDir, `${workspaceId}.json`);
    const raw = await readFile(filePath, "utf-8");
    const workspace = normalizeStoredWorkspace(JSON.parse(raw));
    if (workspace.type !== "audiobook") {
      return { characterId: product.characterId, characterName: product.characterName };
    }
    const chapter = workspace.chapters.find((c) => c.id === workspace.activeChapterId);
    if (!chapter) {
      return { characterId: product.characterId, characterName: product.characterName };
    }
    const segment = chapter.segments.find((s) => s.id === product.segmentId);
    if (!segment) {
      return { characterId: product.characterId, characterName: product.characterName };
    }
    if (segment.characterId || segment.characterName) {
      return {
        characterId: segment.characterId ?? product.characterId,
        characterName: segment.characterName || product.characterName
      };
    }
    return { characterId: product.characterId, characterName: product.characterName };
  } catch {
    return { characterId: product.characterId, characterName: product.characterName };
  }
}

export async function updateAudiobookProducts<T>(workspaceId: string, update: (workspace: StoredAudiobookWorkspace) => T): Promise<T> {
  const operation = workspaceWriteQueue.then(async () => {
    const filePath = path.join(workspacesDir, `${workspaceId}.json`);
    const raw = await readFile(filePath, "utf-8");
    const workspace = normalizeStoredWorkspace(JSON.parse(raw));
    if (workspace.type !== "audiobook") {
      throw Object.assign(new Error("Audiobook workspace not found."), { status: 404 });
    }
    const result = update(workspace);
    const chapter = getActiveAudiobookChapter(workspace);
    syncAudiobookWorkspaceFromChapter(workspace, chapter);
    workspace.updatedAt = new Date().toISOString();
    await writeSingleWorkspaceNow(workspace);
    return result;
  });
  workspaceWriteQueue = operation.then(() => undefined, () => undefined);
  return operation;
}

export async function updateAudiobookProduct(
  workspaceId: string,
  productId: string,
  update: (product: AudiobookProduct, workspace: StoredAudiobookWorkspace) => void
): Promise<AudiobookProduct | null> {
  try {
    const product = await updateAudiobookProducts(workspaceId, (workspace) => {
      const chapter = getActiveAudiobookChapter(workspace);
      const target = chapter.products.find((item) => item.id === productId);
      if (!target) return null;
      update(target, workspace);
      chapter.updatedAt = new Date().toISOString();
      syncAudiobookWorkspaceFromChapter(workspace, chapter);
      return { ...target };
    });
    return product;
  } catch {
    return null;
  }
}

// ====== 设置存储 ======

export function normalizeApiSettings(value: unknown): ApiSettings {
  if (!value || typeof value !== "object") return {};
  const candidate = value as ApiSettings;
  const apiKey = typeof candidate.apiKey === "string" ? candidate.apiKey.trim() : "";
  const apiEndpoint = typeof candidate.apiEndpoint === "string" ? candidate.apiEndpoint.trim() : "";
  return {
    ...(apiKey ? { apiKey } : {}),
    ...(apiEndpoint ? { apiEndpoint } : {})
  };
}

export function normalizeStoredSettings(value: unknown): StoredSettings {
  if (!value || typeof value !== "object") {
    return { llm: { baseUrl: DEFAULT_LLM_BASE_URL, apiKey: "", modelName: DEFAULT_LLM_MODEL } };
  }
  const candidate = value as Record<string, unknown>;
  const apiKey = typeof candidate.apiKey === "string" ? candidate.apiKey.trim() : "";
  const apiEndpoint = typeof candidate.apiEndpoint === "string" ? candidate.apiEndpoint.trim() : "";

  const llmRaw = candidate.llm;
  let llm: LlmSettings;
  if (llmRaw && typeof llmRaw === "object") {
    const l = llmRaw as Record<string, unknown>;
    llm = {
      baseUrl: typeof l.baseUrl === "string" && l.baseUrl.trim() ? l.baseUrl.trim() : DEFAULT_LLM_BASE_URL,
      apiKey: typeof l.apiKey === "string" ? l.apiKey.trim() : "",
      modelName: typeof l.modelName === "string" && l.modelName.trim() ? l.modelName.trim() : DEFAULT_LLM_MODEL
    };
  } else {
    llm = { baseUrl: DEFAULT_LLM_BASE_URL, apiKey: "", modelName: DEFAULT_LLM_MODEL };
  }

  let prompts: StoredPromptTemplate[] = [];
  const promptsRaw = candidate.prompts;
  if (Array.isArray(promptsRaw)) {
    prompts = promptsRaw.filter((p: unknown) => {
      if (!p || typeof p !== "object") return false;
      const obj = p as Record<string, unknown>;
      return typeof obj.id === "string" && typeof obj.category === "string" && typeof obj.name === "string" && typeof obj.content === "string";
    }) as StoredPromptTemplate[];
  }

  let ttsProvider: StoredSettings["ttsProvider"];
  const ttsRaw = candidate.ttsProvider;
  if (ttsRaw && typeof ttsRaw === "object") {
    const t = ttsRaw as Record<string, unknown>;
    const name = typeof t.name === "string" ? t.name.trim() : "";
    if (name) {
      ttsProvider = {
        name,
        baseUrl: typeof t.baseUrl === "string" ? t.baseUrl.trim() : undefined,
        model: typeof t.model === "string" ? t.model.trim() : undefined,
        apiKey: typeof t.apiKey === "string" ? t.apiKey.trim() : undefined,
      };
    }
  }

  let comfyui: StoredSettings["comfyui"];
  const comfyuiRaw = candidate.comfyui;
  if (comfyuiRaw && typeof comfyuiRaw === "object") {
    const c = comfyuiRaw as Record<string, unknown>;
    const url = typeof c.url === "string" ? c.url.trim() : "";
    if (url) comfyui = { url };
  }

  let proxy: StoredSettings["proxy"];
  const proxyRaw = candidate.proxy;
  if (proxyRaw && typeof proxyRaw === "object") {
    const p = proxyRaw as Record<string, unknown>;
    const url = typeof p.url === "string" ? p.url.trim() : "";
    const applyToRaw = p.applyTo;
    if (applyToRaw && typeof applyToRaw === "object") {
      const a = applyToRaw as Record<string, unknown>;
      proxy = {
        url,
        applyTo: {
          llm: Boolean(a.llm),
          image: Boolean(a.image),
          video: Boolean(a.video),
          tts: Boolean(a.tts),
        },
      };
    } else if (url) {
      proxy = { url, applyTo: { llm: false, image: false, video: false, tts: false } };
    }
  }

  let agnes: StoredSettings["agnes"];
  const agnesRaw = candidate.agnes;
  if (agnesRaw && typeof agnesRaw === "object") {
    const a = agnesRaw as Record<string, unknown>;
    const apiKey = typeof a.apiKey === "string" ? a.apiKey.trim() : "";
    const baseUrl = typeof a.baseUrl === "string" && a.baseUrl.trim() ? a.baseUrl.trim() : "https://apihub.agnes-ai.com/v1";
    const imageModel = typeof a.imageModel === "string" && a.imageModel.trim() ? a.imageModel.trim() : "agnes-image-2.1-flash";
    const videoModel = typeof a.videoModel === "string" && a.videoModel.trim() ? a.videoModel.trim() : "agnes-video-v2.0";
    if (apiKey || baseUrl) agnes = { apiKey, baseUrl, imageModel, videoModel };
  }

  let videobook: StoredSettings["videobook"];
  const videobookRaw = candidate.videobook;
  if (videobookRaw && typeof videobookRaw === "object") {
    const v = videobookRaw as Record<string, unknown>;
    const backend = v.backend === "agnes" ? "agnes" : "comfyui";
    videobook = { backend };
  }

  return {
    ...(apiKey ? { apiKey } : {}),
    ...(apiEndpoint ? { apiEndpoint } : {}),
    llm,
    prompts,
    ...(ttsProvider ? { ttsProvider } : {}),
    ...(comfyui ? { comfyui } : {}),
    ...(proxy ? { proxy } : {}),
    ...(agnes ? { agnes } : {}),
    ...(videobook ? { videobook } : {}),
  };
}

export async function readApiSettings(): Promise<ApiSettings> {
  try {
    const raw = await readFile(settingsFilePath, "utf-8");
    return normalizeApiSettings(JSON.parse(raw));
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
    if (code === "ENOENT") return {};
    throw error;
  }
}

export async function writeApiSettings(settings: ApiSettings): Promise<void> {
  const existing = await readStoredSettings();
  const merged: StoredSettings = {
    ...existing,
    ...normalizeApiSettings(settings)
  };
  await mkdir(dataDir, { recursive: true });
  await writeJsonFile(settingsFilePath, merged);
}

export async function readStoredSettings(): Promise<StoredSettings> {
  try {
    const raw = await readFile(settingsFilePath, "utf-8");
    return normalizeStoredSettings(JSON.parse(raw));
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
    if (code === "ENOENT") {
      return { llm: { baseUrl: DEFAULT_LLM_BASE_URL, apiKey: "", modelName: DEFAULT_LLM_MODEL } };
    }
    throw error;
  }
}

export async function writeLlmSettings(llm: LlmSettings): Promise<void> {
  const existing = await readStoredSettings();
  const merged: StoredSettings = { ...existing, llm };
  await mkdir(dataDir, { recursive: true });
  await writeJsonFile(settingsFilePath, merged);
}


