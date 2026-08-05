// ============================================================
// 小说创作类型定义
// 从 ai-novel 迁移并扩展，增加音色配置和视频预留字段
// ============================================================

// ==================== AI 相关类型 ====================

export type ModelProvider = "gemini" | "ollama" | "openai-compatible";

export interface ModelConfig {
  id: string;
  name: string;
  provider: ModelProvider;
  endpoint?: string;
  apiKey?: string;
  modelName: string;
  temperature?: number;
  maxTokens?: number;
  systemPrompt?: string;
  supportsStreaming?: boolean;
  defaultOutputMode?: "streaming" | "traditional";
}

export interface AIResponse {
  content: string;
  tokens?: { prompt: number; completion: number; total: number };
  model?: string;
  finishReason?: string;
  error?: string;
}

export interface AIHistoryRecord {
  id: string;
  chapterId: string;
  timestamp: number;
  prompt: string;
  generatedContent: string;
  modelConfig: {
    modelName: string;
    provider: ModelProvider;
    temperature?: number;
    maxTokens?: number;
  };
  tokens?: { prompt: number; completion: number; total: number };
  metadata?: {
    templateName?: string;
    batchGeneration?: boolean;
    chapterTitle?: string;
    generatedChapterCount?: number;
    operationType?: string;
  };
}

export interface StreamingAIResponse extends AIResponse {
  isComplete: boolean;
  isStreaming?: boolean;
}

export type StreamingCallback = (response: StreamingAIResponse) => void;

// ==================== Prompt 模板 ====================

export type NovelPromptCategory =
  | "inspiration"
  | "character"
  | "outline"
  | "chapter"
  | "edit"
  | "writing"
  | "summary";

export type AudiobookPromptCategory =
  | "audiobook-character-analysis"
  | "audiobook-voice-description-optimize"
  | "audiobook-voice-sample"
  | "audiobook-segmentation"
  | "audiobook-annotation"
  | "audiobook-smart-workspace"
  | "voice-style-optimize"
  | "voice-design-optimize";

export type VideobookPromptCategory =
  | "videobook-scene-split"
  | "videobook-scene-description"
  | "videobook-t2i-prompt"
  | "videobook-i2v-prompt"
  | "videobook-character-design"
  | "videobook-costume-design"
  | "videobook-content-layer"
  | "videobook-novel-parse"
  | "videobook-scene-emotion"
  | "videobook-panel-composition"
  | "videobook-ai-script"
  | "videobook-ai-voiceover";

export type PromptTemplateCategory = NovelPromptCategory | AudiobookPromptCategory | VideobookPromptCategory;

/** 类别中文名称映射 */
export const PROMPT_CATEGORY_LABELS: Record<PromptTemplateCategory, string> = {
  "inspiration": "灵感生成",
  "character": "角色设计",
  "outline": "大纲生成",
  "chapter": "章节规划",
  "writing": "正文写作",
  "edit": "文本编辑",
  "summary": "摘要提取",
  "audiobook-character-analysis": "有声书角色分析",
  "audiobook-voice-description-optimize": "音色描述优化",
  "audiobook-voice-sample": "试听台词生成",
  "audiobook-segmentation": "文本切分",
  "audiobook-annotation": "情感标注",
  "audiobook-smart-workspace": "智能画板规划",
  "voice-style-optimize": "语音风格优化",
  "voice-design-optimize": "音色设计优化",
  "videobook-scene-split": "场景拆分",
  "videobook-scene-description": "场景描述",
  "videobook-t2i-prompt": "生图提示词",
  "videobook-i2v-prompt": "生视频提示词",
  "videobook-character-design": "角色设计提示词",
  "videobook-costume-design": "服饰设计提示词",
  "videobook-content-layer": "内容层编剧",
  "videobook-novel-parse": "小说解析",
  "videobook-scene-emotion": "情感氛围",
  "videobook-panel-composition": "分镜版式",
  "videobook-ai-script": "AI台词生成",
  "videobook-ai-voiceover": "AI旁白生成",
};

/** 小说创作类别列表 */
export const NOVEL_PROMPT_CATEGORIES: NovelPromptCategory[] = [
  "inspiration", "character", "outline", "chapter", "writing", "edit", "summary",
];

/** 有声书类别列表 */
export const AUDIOBOOK_PROMPT_CATEGORIES: AudiobookPromptCategory[] = [
  "audiobook-character-analysis",
  "audiobook-voice-description-optimize",
  "audiobook-voice-sample",
  "audiobook-segmentation",
  "audiobook-annotation",
  "audiobook-smart-workspace",
  "voice-style-optimize",
  "voice-design-optimize",
];

/** Videobook 类别列表 */
export const VIDEOBOOK_PROMPT_CATEGORIES: VideobookPromptCategory[] = [
  "videobook-scene-split",
  "videobook-scene-description",
  "videobook-t2i-prompt",
  "videobook-i2v-prompt",
  "videobook-character-design",
  "videobook-costume-design",
  "videobook-content-layer",
  "videobook-novel-parse",
  "videobook-scene-emotion",
  "videobook-panel-composition",
  "videobook-ai-script",
  "videobook-ai-voiceover",
];

/** 类别可用的变量占位符 */
export const PROMPT_CATEGORY_VARIABLES: Record<PromptTemplateCategory, string[]> = {
  "inspiration": ["inspiration"],
  "character": ["title", "intro"],
  "outline": ["title", "intro", "characters"],
  "chapter": ["title", "outline", "characters"],
  "writing": ["wordCount", "chapterTitle", "summary", "outline", "characters", "previousChapterEnding", "additionalContext"],
  "edit": ["content"],
  "summary": ["chapterTitle", "content"],
  "audiobook-character-analysis": ["characterHints", "novelText"],
  "audiobook-voice-description-optimize": ["name", "gender", "age", "personality", "voiceTraits", "voiceDescription"],
  "audiobook-voice-sample": ["name", "gender", "age", "personality", "voiceDescription", "voiceTraits", "context"],
  "audiobook-segmentation": ["novelText"],
  "audiobook-annotation": ["characterList", "text"],
  "audiobook-smart-workspace": ["sceneDescription", "scriptSegments"],
  "voice-style-optimize": ["style"],
  "voice-design-optimize": ["voiceDescription"],
  "videobook-scene-split": ["novelText", "characterList"],
  "videobook-scene-description": ["text", "speaker", "emotion", "location", "cameraDirection"],
  "videobook-t2i-prompt": ["scenePrompt", "characterDescription"],
  "videobook-i2v-prompt": ["scenePrompt", "motionDescription"],
  "videobook-character-design": ["characterName", "description", "visualHint"],
  "videobook-costume-design": ["characterName", "costumeName", "costumeDescription"],
  "videobook-content-layer": ["scenePrompt", "characterContext"],
  "videobook-novel-parse": ["novelText"],
  "videobook-scene-emotion": ["scenePrompt", "characters"],
  "videobook-panel-composition": ["scenePrompt", "imagePrompt"],
  "videobook-ai-script": ["scenePrompt", "characterList", "novelText"],
  "videobook-ai-voiceover": ["scenePrompt", "context"],
};

export interface PromptTemplate {
  id: string;
  category: PromptTemplateCategory;
  name: string;
  content: string;
}

// ==================== 世界观类型（完整版） ====================

export interface WorldView {
  id: string;
  magicSystem?: MagicSystem;
  technologyLevel?: TechnologyLevel;
  history?: WorldHistory;
  createdAt: number;
  updatedAt: number;
}

export interface MagicSystem {
  name: string;
  description: string;
  rules: string[];
  levels?: MagicLevel[];
  limitations: string;
  castingMethod?: string;
}

export interface MagicLevel {
  name: string;
  description: string;
  requirements?: string;
  abilities?: string;
  order: number;
}

export interface TechnologyLevel {
  era: string;
  description: string;
  keyTechnologies: string[];
  limitations: string;
  energySource?: string;
  transportation?: string;
  communication?: string;
}

export interface WorldHistory {
  overview: string;
  calendarSystem?: string;
  keyEvents: HistoryEvent[];
}

export interface HistoryEvent {
  id: string;
  date: HistoryDate;
  title: string;
  description: string;
  impact?: string;
  relatedCharacterIds?: string[];
  relatedLocationIds?: string[];
}

export interface HistoryDate {
  year: number;
  month?: number;
  day?: number;
  display?: string;
  isFictional?: boolean;
}

// ==================== 地点 ====================

export interface Location {
  id: string;
  name: string;
  type: "city" | "region" | "building" | "landmark" | "dungeon" | "wilderness" | "other";
  description: string;
  geography?: {
    terrain: string;
    climate: string;
    resources?: string[];
  };
  tags?: string[];
  controlledBy?: string;
  connectedLocations?: Array<{
    locationId: string;
    relation: "adjacent" | "trade" | "conflict" | "ally" | "subordinate";
    description?: string;
  }>;
  mapPosition?: { x: number; y: number };
  createdAt: number;
  updatedAt: number;
}

// ==================== 势力 ====================

export interface Faction {
  id: string;
  name: string;
  type: "kingdom" | "empire" | "sect" | "guild" | "family" | "tribe" | "organization" | "alliance" | "other";
  description: string;
  ideology?: string;
  strength?: {
    military?: string;
    economic?: string;
    influence?: string;
    overall: string;
  };
  emblem?: string;
  relations?: Array<{
    factionId: string;
    type: "ally" | "enemy" | "neutral" | "vassal" | "suzerain" | "rival" | "trade";
    description?: string;
  }>;
  controlledLocationIds?: string[];
  memberCharacterIds?: string[];
  leaderId?: string;
  foundedDate?: string;
  headquartersLocationId?: string;
  territoryLocationIds?: string[];
  createdAt: number;
  updatedAt: number;
}

// ==================== 时间线 ====================

export interface Timeline {
  id: string;
  config: {
    calendarSystem: string;
    startYear?: number;
    name?: string;
  };
  events: TimelineEvent[];
  createdAt: number;
  updatedAt: number;
}

export interface TimelineEvent {
  id: string;
  date: HistoryDate;
  title: string;
  description: string;
  type: "plot" | "character" | "world" | "faction" | "battle" | "discovery" | "other";
  impact?: string;
  relatedCharacterIds?: string[];
  relatedLocationIds?: string[];
  relatedFactionIds?: string[];
  relatedChapterId?: string;
  order?: number;
}

// ==================== 规则体系 ====================

export type RuleSystemType =
  | "cultivation"
  | "magic"
  | "tech"
  | "currency"
  | "organization"
  | "profession"
  | "title"
  | "custom";

export interface RuleSystem {
  id: string;
  type: RuleSystemType;
  name: string;
  description: string;
  levels: RuleLevel[];
  appliedToCharacterIds?: string[];
  createdAt: number;
  updatedAt: number;
}

export interface RuleLevel {
  name: string;
  description: string;
  order: number;
  requirements?: string;
  abilities?: string;
  badge?: string;
}

// ==================== 角色出生信息 ====================

export interface CharacterBirthInfo {
  date?: HistoryDate;
  calculationType: "manual" | "auto";
  currentAge?: string;
  storyCurrentDate?: HistoryDate;
}

// ==================== 角色音色配置（新增，核心桥接字段） ====================

export interface CharacterVoiceConfig {
  /** 音色模式：design=文字描述生成，clone=参考音频克隆 */
  mode: "design" | "clone";
  /** 音色设计描述（mode='design' 时使用） */
  voiceDescription?: string;
  /** 参考音频（mode='clone' 时使用，base64 data URL） */
  referenceAudio?: string;
  /** 参考音频文件名 */
  referenceAudioFileName?: string;
  /** 参考音频 MIME 类型 */
  referenceAudioMimeType?: string;
  /** 已生成的音色样本（base64 data URL，可试听） */
  voiceSample?: string;
  /** 默认说话风格 */
  defaultStyle?: string;
  /** 默认情感标签 */
  defaultTags?: string[];
}

// ==================== 旁白风格配置（新增） ====================

export interface NarratorStyle {
  mode: "design" | "clone";
  voiceDescription?: string;
  referenceAudio?: string;
  referenceAudioFileName?: string;
  referenceAudioMimeType?: string;
  voiceSample?: string;
  defaultStyle?: string;
  defaultTags?: string[];
}

// ==================== 小说角色服装 ====================

export interface NovelCostume {
  id: string;
  name: string;
  description: string;
  referenceImage?: string;
  imageStatus?: "pending" | "generating" | "ready" | "error";
}

// ==================== 分镜预规划 ====================

export interface NovelStoryboardScene {
  id: string;
  title: string;
  description: string;
  characterEntries: { characterId: string; costumeId?: string }[];
  estimatedShots: number;
  textRange?: { start: number; end: number };
}

export interface NovelStoryboard {
  id: string;
  chapterId: string;
  scenes: NovelStoryboardScene[];
}

// ==================== 小说角色（扩展版） ====================

export interface NovelCharacter {
  id: string;
  name: string;
  gender: string;
  age: string;
  role: string; // 主角、反派、配角、旁白等
  personality: string;
  background: string;
  relationships: string;
  appearance: string; // 外观描述（视频角色建模用）
  distinctiveFeatures: string; // 标志性特征
  occupation: string;
  motivation: string;
  strengths: string;
  weaknesses: string;
  characterArc: string;

  // 世界观关联
  birthInfo?: CharacterBirthInfo;
  factionId?: string;
  homeLocationId?: string;
  currentLocationId?: string;
  ruleSystemLevel?: { systemId: string; levelName: string };
  birthDate?: HistoryDate;

  // ===== 有声书音色配置（核心桥接字段） =====
  voiceConfig?: CharacterVoiceConfig;

  // ===== 漫剧视觉配置 =====
  referenceImage?: string;
  imageStatus?: "pending" | "generating" | "ready" | "error";
  costumes?: NovelCostume[];
}

// ==================== 结构化语段（含视频预留字段） ====================

export interface NovelSegment {
  id: string;
  /** 类型：旁白 or 对话 */
  type: "narration" | "dialogue";
  /** 说话人：角色名 或 "旁白" */
  speaker: string;
  /** 关联角色ID（对话类型时指向 NovelCharacter.id） */
  characterId?: string;
  /** 文本内容 */
  text: string;
  /** 情感标注 */
  emotion?: string;
  /** 语气风格描述 */
  style?: string;
  /** 音频标签 */
  tags?: string[];
  /** 所属章节ID */
  chapterId: string;
  /** 在章节中的顺序 */
  order: number;

  // ===== 视频生成预留字段（当前不实现） =====
  /** 场景描述 */
  sceneDescription?: string;
  /** 关联地点ID */
  locationId?: string;
  /** 镜头指示 */
  cameraDirection?: string;
}

// ==================== 小说章节 ====================

export interface NovelChapter {
  id: string;
  title: string;
  summary: string; // 章节摘要/大纲
  content: string; // 正文内容
  contentSummary?: string; // 正文摘要（AI提取）
  order: number;
  history?: AIHistoryRecord[];

  // 世界观关联
  mainLocationId?: string;
  involvedFactionIds?: string[];
  timelineEventId?: string;
  storyDate?: HistoryDate;

  /** 该章节的结构化语段（写作时自动生成） */
  segments?: NovelSegment[];
}

// ==================== 小说项目（核心数据模型） ====================

export interface NovelProject {
  id: string;
  title: string;
  type: "novel";

  // ---- 创作数据 ----
  inspiration: string; // 灵感构思
  intro: string; // 简介/梗概
  characters: NovelCharacter[];
  outline: string; // 大纲
  chapters: NovelChapter[];
  virtualChapters: NovelChapter[]; // AI 生成历史记录
  knowledge: KnowledgeItem[];

  // ---- 世界观（完整版） ----
  worldView?: WorldView;
  locations?: Location[];
  factions?: Faction[];
  timeline?: Timeline;
  ruleSystems?: RuleSystem[];
  worldGenre?: string; // 世界观类型（NovelGenre）
  worldSelectedModules?: string[]; // 已选模块（ModuleKey[]）

  // ---- 有声书元数据（核心桥接数据） ----
  narratorStyle?: NarratorStyle;
  segments?: NovelSegment[]; // 全局结构化语段

  // ---- 漫剧分镜预规划 ----
  storyboards?: NovelStoryboard[];

  // ---- 元数据 ----
  createdAt: string;
  updatedAt: string;
}

// ==================== 知识库 ====================

export type KnowledgeCategory = "inspiration" | "character" | "outline" | "chapter" | "writing";

export interface KnowledgeItem {
  id: string;
  name: string;
  content: string;
  type: string;
  size: number;
  addedAt: number;
  category: KnowledgeCategory;
}

// ==================== 小说工作区存储格式 ====================

export type StoredNovelWorkspace = {
  id: string;
  type: "novel";
  name: string;
  createdAt: string;
  updatedAt: string;
  novelProject: NovelProject;
};

// ==================== 导出到有声书的数据格式 ====================

export interface NovelToAudiobookExport {
  metadata: {
    title: string;
    genre?: string;
    totalChapters: number;
  };
  characters: NovelCharacter[];
  narratorStyle: NarratorStyle;
  chapters: {
    id: string;
    title: string;
    segments: NovelSegment[];
  }[];
}

// ==================== Videobook / 漫剧类型 ====================

export interface VideobookCostume {
  id: string;
  name: string;
  description: string;
  referenceImage?: string;
  imageStatus?: "pending" | "generating" | "ready" | "error" | "prompt_ready";
}

export interface VideobookShot {
  id: string;
  order: number;
  imagePrompt?: string;
  videoPrompt?: string;
  imageUrl?: string;
  lastFrameUrl?: string;
  videoUrl?: string;
  duration?: number;
  transitionIn?: string;
  transitionOut?: string;
  costumeOverrides?: Record<string, string>;
  imageStatus: "pending" | "generating" | "ready" | "error";
  videoStatus: "pending" | "generating" | "ready" | "error";
  isStale?: boolean;
}

export interface VideobookSceneCharacterEntry {
  characterId: string;
  costumeId?: string;
}

export interface VideobookEpisode {
  id: string;
  title: string;
  sequence: number;
  sceneIds: string[];
  sourceChapterId?: string;
  status: "draft" | "processing" | "completed";
}

export type VideobookAudioSource = "video-embedded" | "tts" | "none";

export type VideobookUtteranceKind = "dialogue" | "voiceover" | "sfx";

export interface VideobookUtterance {
  id: string;
  kind: VideobookUtteranceKind;
  characterId?: string;
  text?: string;
  emotion?: string;
  description?: string;
  audioUrl?: string;
  audioDuration?: number;
  audioStatus: "pending" | "generating" | "ready" | "error" | "skipped";
  audioError?: string;
}

export interface VideobookScene {
  id: string;
  order: number;
  episodeId?: string;
  title: string;
  scenePrompt: string;
  novelText?: string;
  cameraDirection?: string;
  characterIds: string[];
  characterEntries?: VideobookSceneCharacterEntry[];
  imagePrompt?: string;
  videoPrompt?: string;
  imageStatus: "pending" | "generating" | "ready" | "error";
  imageUrl: string | null;
  imageSource: "comfyui-t2i" | "external" | null;
  imageError?: string;
  firstFrameUrl?: string;
  lastFrameUrl?: string;
  videoStatus: "pending" | "generating" | "ready" | "error";
  videoUrl: string | null;
  videoDuration?: number;
  videoError?: string;
  audioSource?: VideobookAudioSource;
  audioStatus: "pending" | "generating" | "ready" | "error" | "skipped";
  audioUrl: string | null;
  audioDuration?: number;
  audioError?: string;
  panelLayout?: {
    pageLayout: "single" | "split-2" | "grid-4" | "grid-6";
    gridPosition?: { row: number; col: number; rowSpan: number; colSpan: number };
    caption?: string;
  };
  transition?: "cut" | "fade" | "dissolve";
  shots?: VideobookShot[];
  utterances?: VideobookUtterance[];
  isStale?: boolean;
}

export interface VideobookCharacter {
  id: string;
  name: string;
  imageUrl?: string;
  imagePrompt?: string;
  description?: string;
  visualHint?: string;
  referenceImageHistory?: string[];
  voiceSource?: "none" | "design" | "clone";
  voiceDescription?: string;
  referenceAudioUrl?: string;
  voiceSampleUrl?: string;
  voiceStatus?: "pending" | "generating" | "ready" | "error";
  costumes?: VideobookCostume[];
  imageStatus?: "pending" | "generating" | "ready" | "error" | "prompt_only";
  imageError?: string;
  isStale?: boolean;
}

export type VideobookStatus = "scenes" | "storyboarding" | "composing" | "video" | "audio" | "rendering" | "ready";

export type StoredVideobookWorkspace = {
  id: string;
  type: "videobook";
  name: string;
  sourceType: "novel" | "audiobook" | null;
  sourceWorkspaceId: string | null;
  scenes: VideobookScene[];
  characters: VideobookCharacter[];
  episodes?: VideobookEpisode[];
  defaultAudioSource?: VideobookAudioSource;
  audioSource?: VideobookAudioSource;
  comfyuiUrl: string;
  workflowId?: string;
  enableSfx?: boolean;
  status: VideobookStatus;
  episodeCount?: number;
  currentEpisode?: number;
  generationMode?: "keyframe" | "reference";
  createdAt: string;
  updatedAt: string;
};
