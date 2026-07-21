// ============================================================
// 服务端类型定义 — 从 server/index.ts 提取
// 与 src/types/novel.ts 保持同步
// ============================================================

// ====== API / 网络类型 ======

export type MimoPayload = {
  model: "mimo-v2.5-tts-voiceclone";
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  audio: { format: "wav"; voice: string };
};

export type MimoVoiceDesignPayload = {
  model: "mimo-v2.5-tts-voicedesign";
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  audio: { format: "wav" };
};

export type MimoChatPayload = {
  model: string;
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  temperature?: number;
  top_p?: number;
  thinking?: { type: "enabled" | "disabled" };
};

export type MimoResponse = {
  choices?: Array<{
    message?: { content?: string; audio?: { data?: string } };
  }>;
};

export type VoiceStyleOptimizePayload = { style: string };
export type VoiceDesignOptimizePayload = { voiceDescription: string };
export type VoiceDesignPayload = {
  voiceDescription: string;
  text: string;
  instruction?: string;
  format?: string;
};

export type SmartWorkspacePlan = {
  workspaceName?: unknown;
  voiceDescription?: unknown;
  segments?: unknown;
};

export type SmartWorkspaceSegment = {
  index: number;
  title: string;
  directorText: string;
};

export type ApiSettings = {
  apiKey?: string;
  apiEndpoint?: string;
};

export type LlmSettings = {
  baseUrl: string;
  apiKey: string;
  modelName: string;
};

export type StoredPromptTemplate = {
  id: string;
  category: string;
  name: string;
  content: string;
};

export type StoredSettings = {
  apiKey?: string;
  apiEndpoint?: string;
  llm: LlmSettings;
  prompts?: StoredPromptTemplate[];
  ttsProvider?: {
    name: string;
    baseUrl?: string;
    model?: string;
    apiKey?: string;
  };
};

// ====== 有声书类型 ======

export type AudiobookCharacter = {
  id: string;
  name: string;
  roleType: "narrator" | "protagonist" | "supporting" | "custom";
  aliases: string[];
  voiceSource: "analysis" | "manualDesign" | "manualClone";
  voiceMode: "designed" | "cloned";
  isSystem?: boolean;
  isVoiceLocked?: boolean;
  gender: string;
  age: string;
  voiceTraits: string;
  personality: string;
  voiceDescription: string;
  voiceSampleText?: string;
  voiceDataUrl: string | null;
  voiceStatus: "pending" | "generating" | "ready" | "error";
  voiceError?: string;
  referenceAudioDataUrl?: string;
  referenceAudioFileName?: string;
  referenceAudioMimeType?: string;
};

export type AudiobookSegment = {
  id: string;
  text: string;
  characterId: string | null;
  characterName: string;
  emotion: string;
  style?: string;
  isAutoAnnotated: boolean;
  isSoundEffect?: boolean;
};

export type AudiobookProduct = {
  id: string;
  segmentId: string;
  characterId: string | null;
  characterName: string;
  text: string;
  instruction: string;
  audioDataUrl: string | null;
  status: "pending" | "generating" | "ready" | "error";
  error?: string;
  elapsedMs?: number;
  createdAt: string;
  synthesisMethod: "voiceClone" | "voiceDesign";
  isSoundEffect?: boolean;
};

export type AudiobookChapter = {
  id: string;
  title: string;
  novelText: string;
  characterHints: string;
  segments: AudiobookSegment[];
  products: AudiobookProduct[];
  phase: "character-creation" | "annotation" | "generation";
  createdAt: string;
  updatedAt: string;
};

export type StoredAudiobookWorkspace = {
  id: string;
  type: "audiobook";
  name: string;
  createdAt: string;
  updatedAt: string;
  activeChapterId: string;
  novelText: string;
  characterHints: string;
  characters: AudiobookCharacter[];
  segments: AudiobookSegment[];
  products: AudiobookProduct[];
  phase: "character-creation" | "annotation" | "generation";
  chapters: AudiobookChapter[];
};

// ====== 画板类型 ======

export type StoredBoardWorkspace = {
  id: string;
  type: "board";
  name: string;
  createdAt: string;
  updatedAt: string;
  nodes: unknown[];
  edges: unknown[];
  stashItems: unknown[];
  viewport?: unknown;
};

// ====== 小说类型 ======
// 与 src/types/novel.ts 保持一致（后者是规范版本）

export type CharacterVoiceConfig = {
  mode: "design" | "clone";
  voiceDescription?: string;
  referenceAudio?: string;
  referenceAudioFileName?: string;
  referenceAudioMimeType?: string;
  voiceSample?: string;
  defaultStyle?: string;
  defaultTags?: string[];
};

export type NovelCharacter = {
  id: string;
  name: string;
  gender: string;
  age: string;
  role: string;
  personality: string;
  background: string;
  relationships: string;
  appearance: string;
  distinctiveFeatures: string;
  occupation: string;
  motivation: string;
  strengths: string;
  weaknesses: string;
  characterArc: string;
  factionId?: string;
  homeLocationId?: string;
  currentLocationId?: string;
  birthInfo?: { date?: { year: number; month?: number; day?: number }; calculationType: "manual" | "auto"; currentAge?: string; storyCurrentDate?: { year: number; month?: number; day?: number; display?: string; isFictional?: boolean } };
  ruleSystemLevel?: { systemId: string; levelName: string };
  birthDate?: { year: number; month?: number; day?: number; display?: string; isFictional?: boolean };
  voiceConfig?: CharacterVoiceConfig;
};

export type NovelSegment = {
  id: string;
  type: "narration" | "dialogue";
  speaker: string;
  characterId?: string;
  text: string;
  emotion?: string;
  style?: string;
  tags?: string[];
  chapterId: string;
  order: number;
  sceneDescription?: string;
  locationId?: string;
  cameraDirection?: string;
};

export type NovelChapter = {
  id: string;
  title: string;
  summary: string;
  content: string;
  contentSummary?: string;
  order: number;
  segments?: NovelSegment[];
  mainLocationId?: string;
  involvedFactionIds?: string[];
  timelineEventId?: string;
  storyDate?: { year: number; month?: number; day?: number; display?: string; isFictional?: boolean };
  history?: Array<{ id: string; chapterId: string; timestamp: number; prompt: string; generatedContent: string; modelConfig: { modelName: string; provider: string }; tokens?: { prompt: number; completion: number; total: number } }>;
};

export type NarratorStyle = {
  mode: "design" | "clone";
  voiceDescription?: string;
  referenceAudio?: string;
  referenceAudioFileName?: string;
  referenceAudioMimeType?: string;
  voiceSample?: string;
  defaultStyle?: string;
  defaultTags?: string[];
};

export type NovelProject = {
  id: string;
  title: string;
  type: "novel";
  inspiration: string;
  intro: string;
  characters: NovelCharacter[];
  outline: string;
  chapters: NovelChapter[];
  narratorStyle?: NarratorStyle;
  segments?: NovelSegment[];
  virtualChapters?: NovelChapter[];
  knowledge?: Array<{ id: string; name: string; content: string; type: string; size: number; addedAt: number; category: string }>;
  worldView?: unknown;
  locations?: Array<{ id: string; name: string; type: string; description: string }>;
  factions?: Array<{ id: string; name: string; type: string; description: string }>;
  timeline?: unknown;
  ruleSystems?: unknown[];
  worldGenre?: string;
  worldSelectedModules?: string[];
  createdAt: string;
  updatedAt: string;
};

export type StoredNovelWorkspace = {
  id: string;
  type: "novel";
  name: string;
  createdAt: string;
  updatedAt: string;
  novelProject: NovelProject;
};

// ====== Videobook 类型（未来） ======

export type VideobookScene = {
  id: string;
  order: number;
  title: string;
  scenePrompt: string;
  cameraDirection?: string;
  characterIds: string[];
  imageStatus: "pending" | "generating" | "ready" | "error";
  imageUrl: string | null;
  imageSource: "comfyui-t2i" | "external" | null;
  imagePrompt?: string;
  videoStatus: "pending" | "generating" | "ready" | "error";
  videoUrl: string | null;
  videoDuration?: number;
  audioStatus: "pending" | "generating" | "ready" | "error";
  audioUrl: string | null;
  audioDuration?: number;
  transition?: "cut" | "fade" | "dissolve";
};

export type VideobookCharacter = {
  id: string;
  name: string;
  imageUrl?: string;
  description?: string;
};

export type StoredVideobookWorkspace = {
  id: string;
  type: "videobook";
  name: string;
  sourceType: "novel" | "audiobook" | null;
  sourceWorkspaceId: string | null;
  scenes: VideobookScene[];
  characters: VideobookCharacter[];
  audioSource: "mimo-tts" | "moss-tts" | "comfyui";
  comfyuiUrl: string;
  status: "scenes" | "storyboarding" | "video" | "audio" | "rendering" | "ready";
  createdAt: string;
  updatedAt: string;
};

// ====== 工作区通用类型 ======

export type StoredWorkspace =
  | StoredBoardWorkspace
  | StoredAudiobookWorkspace
  | StoredNovelWorkspace;

export type WorkspaceStore = {
  activeWorkspaceId: string | null;
  workspaces: StoredWorkspace[];
};

export type WorkspaceIndexItem = {
  id: string;
  type: "board" | "audiobook" | "novel";
  name: string;
  createdAt: string;
  updatedAt: string;
  characterCount?: number;
  segmentCount?: number;
  chapterCount?: number;
  wordCount?: number;
  nodeCount?: number;
  edgeCount?: number;
  stashCount?: number;
  phase?: string;
};

export type WorkspaceIndex = {
  activeWorkspaceId: string | null;
  workspaces: WorkspaceIndexItem[];
};

// ====== 切分/分割类型 ======

export type AudiobookSegmentationItem = {
  speaker?: unknown;
  text?: unknown;
  emotion?: unknown;
  isSoundEffect?: unknown;
};


