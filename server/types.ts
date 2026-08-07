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
  comfyui?: { url: string };
  proxy?: {
    url: string;
    applyTo: {
      llm: boolean;
      image: boolean;
      video: boolean;
      tts: boolean;
    };
  };
  agnes?: {
    apiKey?: string;
    baseUrl?: string;
    imageModel?: string;
    videoModel?: string;
  };
  videobook?: {
    backend?: "comfyui" | "agnes";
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
// 从 src/types/novel 导入（规范版本）

import type {
  CharacterVoiceConfig,
  NarratorStyle,
  NovelCharacter,
  NovelCostume,
  NovelStoryboard,
  NovelStoryboardScene,
  NovelSegment,
  NovelChapter,
  NovelProject,
  StoredNovelWorkspace,
  VideobookScene,
  VideobookCharacter,
  VideobookShot,
  VideobookEpisode,
  VideobookCostume,
  VideobookSceneCharacterEntry,
  VideobookAudioSource,
  VideobookUtterance,
  VideobookUtteranceKind,
  VideobookStatus,
  StoredVideobookWorkspace,
} from "../src/types/novel";

export type {
  CharacterVoiceConfig,
  NarratorStyle,
  NovelCharacter,
  NovelCostume,
  NovelStoryboard,
  NovelStoryboardScene,
  NovelSegment,
  NovelChapter,
  NovelProject,
  StoredNovelWorkspace,
  VideobookScene,
  VideobookCharacter,
  VideobookShot,
  VideobookEpisode,
  VideobookCostume,
  VideobookSceneCharacterEntry,
  VideobookAudioSource,
  VideobookUtterance,
  VideobookUtteranceKind,
  VideobookStatus,
  StoredVideobookWorkspace,
};

// ====== 工作区通用类型 ======

export type StoredWorkspace =
  | StoredBoardWorkspace
  | StoredAudiobookWorkspace
  | StoredNovelWorkspace
  | StoredVideobookWorkspace;

export type WorkspaceStore = {
  activeWorkspaceId: string | null;
  workspaces: StoredWorkspace[];
};

export type WorkspaceIndexItem = {
  id: string;
  type: "board" | "audiobook" | "novel" | "videobook";
  name: string;
  createdAt: string;
  updatedAt: string;
  characterCount?: number;
  segmentCount?: number;
  chapterCount?: number;
  wordCount?: number;
  sceneCount?: number;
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


