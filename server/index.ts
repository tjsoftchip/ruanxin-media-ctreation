import cors from "cors";
import dotenv from "dotenv";
import express, { type NextFunction, type Request, type Response } from "express";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import multer from "multer";

dotenv.config();

const app = express();
const port = Number(process.env.PORT || 3001);
const staticDir = process.env.MIMO_STATIC_DIR ? path.resolve(process.env.MIMO_STATIC_DIR) : "";
const maxAudioBytes = Math.floor(7.5 * 1024 * 1024);
const allowedMimeTypes = new Set([
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/m4a",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "video/mp4"
]);
const mimoEndpoint = "https://api.xiaomimimo.com/v1/chat/completions";
const DEFAULT_LLM_BASE_URL = "https://api.xiaomimimo.com/v1";
const DEFAULT_LLM_MODEL = "mimo-v2.5-pro";
const dataDir = path.resolve(process.env.MIMO_DATA_DIR || path.join(process.cwd(), "data"));
const workspacesDir = path.join(dataDir, "workspaces");
const audioFilesDir = path.join(dataDir, "audio");
const workspaceFilePath = path.join(dataDir, "workspaces.json");
const settingsFilePath = path.join(dataDir, "settings.json");
const audiobookProductTimeoutMs = 60000;
let workspaceWriteQueue: Promise<void> = Promise.resolve();
let workspaceWriteSequence = 0;
const activeAudiobookGenerationJobs = new Set<string>();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: maxAudioBytes,
    files: 1
  }
});

type MimoPayload = {
  model: "mimo-v2.5-tts-voiceclone";
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  audio: {
    format: "wav";
    voice: string;
  };
};

type MimoVoiceDesignPayload = {
  model: "mimo-v2.5-tts-voicedesign";
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  audio: {
    format: "wav";
  };
};

type MimoChatPayload = {
  model: string;
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  temperature?: number;
  top_p?: number;
  thinking?: {
    type: "enabled" | "disabled";
  };
};

type AudiobookSegmentationItem = {
  speaker?: unknown;
  text?: unknown;
  emotion?: unknown;
  isSoundEffect?: unknown;
};

type MimoResponse = {
  choices?: Array<{
    message?: {
      content?: string;
      audio?: {
        data?: string;
      };
    };
  }>;
};

type VoiceStyleOptimizePayload = {
  style: string;
};

type VoiceDesignOptimizePayload = {
  voiceDescription: string;
};

type VoiceDesignPayload = {
  voiceDescription: string;
  text: string;
  instruction?: string;
  format?: string;
};

type SmartWorkspacePlan = {
  workspaceName?: unknown;
  voiceDescription?: unknown;
  segments?: unknown;
};

type SmartWorkspaceSegment = {
  index: number;
  title: string;
  directorText: string;
};

type ApiSettings = {
  apiKey?: string;
  apiEndpoint?: string;
};

type LlmSettings = {
  baseUrl: string;
  apiKey: string;
  modelName: string;
};

type StoredPromptTemplate = {
  id: string;
  category: string;
  name: string;
  content: string;
};

type StoredSettings = {
  apiKey?: string;
  apiEndpoint?: string;
  llm: LlmSettings;
  prompts?: StoredPromptTemplate[];
};

// ====== 有声书专用类型 ======

type AudiobookCharacter = {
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

type AudiobookSegment = {
  id: string;
  text: string;
  characterId: string | null;
  characterName: string;
  emotion: string;
  style?: string;
  isAutoAnnotated: boolean;
  isSoundEffect?: boolean;
};

type AudiobookProduct = {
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

type AudiobookChapter = {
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

type StoredBoardWorkspace = {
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

type StoredAudiobookWorkspace = {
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

// ====== 小说创作类型 ======

type NovelCharacterVoiceConfig = {
  mode: "design" | "clone";
  voiceDescription?: string;
  referenceAudio?: string;
  referenceAudioFileName?: string;
  referenceAudioMimeType?: string;
  voiceSample?: string;
  defaultStyle?: string;
  defaultTags?: string[];
};

type NovelCharacter = {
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
  voiceConfig?: NovelCharacterVoiceConfig;
};

type NovelSegment = {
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

type NovelChapter = {
  id: string;
  title: string;
  summary: string;
  content: string;
  contentSummary?: string;
  order: number;
  segments?: NovelSegment[];
};

type NarratorStyle = {
  mode: "design" | "clone";
  voiceDescription?: string;
  referenceAudio?: string;
  voiceSample?: string;
  defaultStyle?: string;
  defaultTags?: string[];
};

type NovelProject = {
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
  createdAt: string;
  updatedAt: string;
};

type StoredNovelWorkspace = {
  id: string;
  type: "novel";
  name: string;
  createdAt: string;
  updatedAt: string;
  novelProject: NovelProject;
};

type StoredWorkspace = StoredBoardWorkspace | StoredAudiobookWorkspace | StoredNovelWorkspace;

type WorkspaceStore = {
  activeWorkspaceId: string | null;
  workspaces: StoredWorkspace[];
};

type WorkspaceIndexItem = {
  id: string;
  type: "board" | "audiobook" | "novel";
  name: string;
  createdAt: string;
  updatedAt: string;
  // 轻量统计信息，避免 list 接口加载完整 workspace
  characterCount?: number;
  segmentCount?: number;
  chapterCount?: number;
  wordCount?: number;
  nodeCount?: number;
  edgeCount?: number;
  stashCount?: number;
  phase?: string;
};

type WorkspaceIndex = {
  activeWorkspaceId: string | null;
  workspaces: WorkspaceIndexItem[];
};

app.use(cors());
// 画板会持久化参考音频和生成产物的 data URL，本地工作站需要更高的 JSON 限制。
app.use(express.json({ limit: "80mb" }));

function getApiConfig(req: { headers: Record<string, string | string[] | undefined> }): { apiKey: string | undefined; apiEndpoint: string } {
  const headerKey = req.headers["x-api-key"];
  const apiKey = (typeof headerKey === "string" && headerKey.trim()) ? headerKey.trim() : process.env.MIMO_API_KEY;

  const headerEndpoint = req.headers["x-api-endpoint"];
  const apiEndpoint = (typeof headerEndpoint === "string" && headerEndpoint.trim()) ? headerEndpoint.trim() : mimoEndpoint;

  return { apiKey, apiEndpoint };
}

app.get("/api/status", (_req, res) => {
  res.json({
    ok: true,
    model: "mimo-v2.5-tts-voiceclone",
    apiKeyConfigured: Boolean(process.env.MIMO_API_KEY),
    hasEnvKey: Boolean(process.env.MIMO_API_KEY),
    maxAudioBytes,
    allowedMimeTypes: Array.from(allowedMimeTypes)
  });
});

app.get("/api/settings", async (_req, res, next) => {
  try {
    const settings = await readApiSettings();
    const stored = await readStoredSettings();
    res.json({
      apiKey: settings.apiKey ?? process.env.MIMO_API_KEY ?? "",
      apiEndpoint: settings.apiEndpoint ?? mimoEndpoint,
      configured: Boolean(settings.apiKey || process.env.MIMO_API_KEY),
      llm: stored.llm
    });
  } catch (error) {
    next(error);
  }
});

app.put("/api/settings", async (req: Request<unknown, unknown, ApiSettings>, res, next) => {
  try {
    const apiKey = typeof req.body.apiKey === "string" ? req.body.apiKey.trim() : "";
    const apiEndpoint = typeof req.body.apiEndpoint === "string" ? req.body.apiEndpoint.trim() : "";

    if (!apiKey) {
      return res.status(400).json({ error: "API Key is required." });
    }

    const settings: ApiSettings = {
      apiKey,
      apiEndpoint: apiEndpoint || mimoEndpoint
    };

    await writeApiSettings(settings);
    const stored = await readStoredSettings();
    res.json({
      apiKey: settings.apiKey,
      apiEndpoint: settings.apiEndpoint,
      configured: true,
      llm: stored.llm
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/llm/settings", async (_req, res, next) => {
  try {
    const stored = await readStoredSettings();
    res.json(stored.llm);
  } catch (error) {
    next(error);
  }
});

app.put("/api/llm/settings", async (req: Request<unknown, unknown, LlmSettings>, res, next) => {
  try {
    const baseUrl = typeof req.body.baseUrl === "string" && req.body.baseUrl.trim() ? req.body.baseUrl.trim() : DEFAULT_LLM_BASE_URL;
    const apiKey = typeof req.body.apiKey === "string" ? req.body.apiKey.trim() : "";
    const modelName = typeof req.body.modelName === "string" && req.body.modelName.trim() ? req.body.modelName.trim() : DEFAULT_LLM_MODEL;

    const llm: LlmSettings = { baseUrl, apiKey, modelName };
    await writeLlmSettings(llm);
    res.json(llm);
  } catch (error) {
    next(error);
  }
});

// ====== 提示词管理 API ======

app.get("/api/prompts", async (_req, res, next) => {
  try {
    const stored = await readStoredSettings();
    res.json(stored.prompts || []);
  } catch (error) {
    next(error);
  }
});

app.put("/api/prompts", async (req: Request<unknown, unknown, StoredPromptTemplate[]>, res, next) => {
  try {
    const prompts = Array.isArray(req.body) ? req.body : [];
    // 验证每个模板
    const valid = prompts.filter((p) => {
      if (!p || typeof p !== "object") return false;
      return typeof p.id === "string" && typeof p.category === "string" && typeof p.name === "string" && typeof p.content === "string";
    });
    const stored = await readStoredSettings();
    const merged: StoredSettings = { ...stored, prompts: valid };
    await mkdir(dataDir, { recursive: true });
    await writeJsonFile(settingsFilePath, merged);
    res.json(valid);
  } catch (error) {
    next(error);
  }
});

app.post("/api/prompts/reset", async (_req, res, next) => {
  try {
    const stored = await readStoredSettings();
    const merged: StoredSettings = { ...stored, prompts: [] };
    await mkdir(dataDir, { recursive: true });
    await writeJsonFile(settingsFilePath, merged);
    res.json([]);
  } catch (error) {
    next(error);
  }
});

/** 从设置中获取指定类别的自定义提示词，找不到返回 null */
async function getCustomPrompt(category: string, promptId?: string): Promise<string | null> {
  const stored = await readStoredSettings();
  const prompts = stored.prompts || [];
  if (promptId) {
    const found = prompts.find((p) => p.id === promptId && p.category === category);
    if (found) return found.content;
  }
  // 没有指定 id 则返回该类别的第一个自定义模板
  const found = prompts.find((p) => p.category === category);
  return found ? found.content : null;
}

app.post("/api/models", async (req, res, next) => {
  try {
    const stored = await readStoredSettings();
    const headerKey = req.headers["x-api-key"];
    const globalKey = (typeof headerKey === "string" && headerKey.trim()) ? headerKey.trim() : stored.apiKey || process.env.MIMO_API_KEY || "";
    const baseUrl = (typeof req.body?.baseUrl === "string" && req.body.baseUrl.trim()) ? req.body.baseUrl.trim().replace(/\/+$/, "") : stored.llm.baseUrl.replace(/\/+$/, "");
    const apiKey = (typeof req.body?.apiKey === "string" && req.body.apiKey.trim()) ? req.body.apiKey.trim() : (stored.llm.apiKey || globalKey);
    const modelsUrl = `${baseUrl}/models`;

    const response = await fetch(modelsUrl, {
      method: "GET",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      }
    });

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      return res.status(response.status).json({
        error: `获取模型列表失败：HTTP ${response.status}`,
        details: body.slice(0, 500)
      });
    }

    const data = await response.json() as { data?: Array<{ id: string }> };
    const models = (data.data || []).map((m) => m.id).filter(Boolean);
    res.json({ models });
  } catch (error) {
    next(error);
  }
});

/** LLM 聊天代理 — 供小说创作模块的 AI 功能使用 */
app.post("/api/llm/chat", async (req, res, next) => {
  try {
    const llm = await getLlmConfig(req);
    if (!llm.apiKey) {
      return res.status(500).json({ error: "LLM API Key 未配置。" });
    }

    const messages = req.body?.messages;
    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: "messages 不能为空。" });
    }

    const temperature = typeof req.body?.temperature === "number" ? req.body.temperature : 0.7;
    const maxTokens = typeof req.body?.maxTokens === "number" ? req.body.maxTokens : undefined;
    const modelOverride = typeof req.body?.model === "string" && req.body.model.trim() ? req.body.model.trim() : undefined;

    const payload = buildLlmPayload(
      modelOverride || llm.modelName,
      messages,
      { temperature }
    );
    if (maxTokens) {
      (payload as Record<string, unknown>).max_tokens = maxTokens;
    }

    let upstreamResponse;
    try {
      upstreamResponse = await fetch(`${llm.baseUrl}/chat/completions`, {
        method: "POST",
        headers: buildLlmHeaders(llm.apiKey),
        body: JSON.stringify(payload)
      });
    } catch (fetchError) {
      const detail = fetchError instanceof Error ? fetchError.message : String(fetchError);
      return res.status(502).json({ error: `无法连接LLM服务 (${llm.baseUrl})`, details: detail });
    }

    const responseText = await upstreamResponse.text();
    if (!upstreamResponse.ok) {
      return res.status(upstreamResponse.status).json({ error: "LLM调用失败", details: responseText });
    }

    const parsed = parseJson(responseText) as MimoResponse & { usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } };
    const content = parsed?.choices?.[0]?.message?.content || "";
    const usage = parsed?.usage;
    res.json({
      content,
      tokens: usage ? {
        prompt: usage.prompt_tokens ?? 0,
        completion: usage.completion_tokens ?? 0,
        total: usage.total_tokens ?? 0
      } : undefined,
      raw: parsed
    });
  } catch (error) {
    next(error);
  }
});

/** LLM 流式聊天代理 — 供写作编辑器使用 */
app.post("/api/llm/chat/stream", async (req, res, next) => {
  try {
    const llm = await getLlmConfig(req);
    if (!llm.apiKey) {
      return res.status(500).json({ error: "LLM API Key 未配置。" });
    }

    const messages = req.body?.messages;
    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: "messages 不能为空。" });
    }

    const temperature = typeof req.body?.temperature === "number" ? req.body.temperature : 0.7;
    const modelOverride = typeof req.body?.model === "string" && req.body.model.trim() ? req.body.model.trim() : undefined;

    const payload: Record<string, unknown> = {
      model: modelOverride || llm.modelName,
      messages,
      temperature,
      stream: true
    };
    if (isMimoModel(modelOverride || llm.modelName)) {
      payload.thinking = { type: "disabled" };
    }

    let upstreamResponse;
    try {
      upstreamResponse = await fetch(`${llm.baseUrl}/chat/completions`, {
        method: "POST",
        headers: buildLlmHeaders(llm.apiKey),
        body: JSON.stringify(payload)
      });
    } catch (fetchError) {
      const detail = fetchError instanceof Error ? fetchError.message : String(fetchError);
      return res.status(502).json({ error: `无法连接LLM服务 (${llm.baseUrl})`, details: detail });
    }

    if (!upstreamResponse.ok) {
      const body = await upstreamResponse.text().catch(() => "");
      return res.status(upstreamResponse.status).json({ error: "LLM调用失败", details: body });
    }

    // 流式转发 SSE
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");

    const reader = upstreamResponse.body?.getReader();
    if (!reader) {
      res.end();
      return;
    }

    const decoder = new TextDecoder();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        res.write(chunk);
      }
    } catch {
      // 流中断
    }
    res.end();
  } catch (error) {
    next(error);
  }
});

app.post("/api/voice-style/optimize", async (req: Request<unknown, unknown, VoiceStyleOptimizePayload>, res, next) => {
  const startedAt = Date.now();

  try {
    const llm = await getLlmConfig(req);
    if (!llm.apiKey) {
      return res.status(500).json({
        error: "MIMO_API_KEY is not configured. Copy .env.example to .env and set your key."
      });
    }

    const style = String(req.body?.style || "").trim();
    if (!style) {
      return res.status(400).json({ error: "Voice style text is required." });
    }

    const customPrompt = await getCustomPrompt("voice-style-optimize");
    const defaultUserContent = [
      "请优化下面的语音风格描述：",
      "",
      "要求：",
      "1. 只保留三个核心要素：情感、语气、语速。",
      "2. 不要补充其他内容，精炼表达。",
      "3. 控制在 15 字左右。",
      "",
      `用户原文：${style}`
    ].join("\n");

    const userContent = customPrompt
      ? customPrompt.replace(/\{style\}/g, style)
      : defaultUserContent;

    const payload = {
      model: llm.modelName,
      messages: [
        {
          role: "system",
          content: customPrompt
            ? "只输出优化后的提示词，不要解释，不要使用 Markdown。"
            : "你是专业的 TTS 语音风格提示词编辑。你的任务是把用户的语音风格描述优化为简短精炼的导演文本。只输出优化后的提示词，不要解释，不要使用 Markdown。"
        },
        {
          role: "user",
          content: userContent
        }
      ],
      temperature: 0.6
    };

    const upstreamResponse = await fetch(`${llm.baseUrl}/chat/completions`, {
      method: "POST",
      headers: buildLlmHeaders(llm.apiKey),
      body: JSON.stringify(payload)
    });

    const responseText = await upstreamResponse.text();
    const elapsedMs = Date.now() - startedAt;
    const parsed = parseJson(responseText);

    if (!upstreamResponse.ok) {
      return res.status(upstreamResponse.status).json({
        error: "MiMo style optimization request failed.",
        status: upstreamResponse.status,
        elapsedMs,
        details: parsed ?? responseText
      });
    }

    const optimizedText = extractMessageContent(parsed);
    if (!optimizedText) {
      return res.status(502).json({
        error: "MiMo response did not include choices[0].message.content.",
        elapsedMs,
        details: parsed
      });
    }

    res.json({
      optimizedText: optimizedText.trim(),
      elapsedMs
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/voice-design/optimize", async (req: Request<unknown, unknown, VoiceDesignOptimizePayload>, res, next) => {
  const startedAt = Date.now();

  try {
    const llm = await getLlmConfig(req);
    if (!llm.apiKey) {
      return res.status(500).json({
        error: "MIMO_API_KEY is not configured. Copy .env.example to .env and set your key."
      });
    }

    const voiceDescription = String(req.body?.voiceDescription || "").trim();
    if (!voiceDescription) {
      return res.status(400).json({ error: "Voice design description is required." });
    }

    const customPrompt = await getCustomPrompt("voice-design-optimize");
    const defaultUserContent = [
      "请润色下面的音色描述，使其更适合用文本设计音色进行语音合成。",
      "",
      "要求：",
      "1. 输出 1 到 4 句中文，清晰描述核心音色特征，不要过长。",
      "2. 优先补全这些维度：性别与年龄、声音质感、情绪/语气、语速/节奏。",
      "3. 可适度加入角色身份、说话风格、使用场景或时代质感，但不要堆砌。",
      "4. 避免互相矛盾的要求，例如童稚声音和强烈 CEO 气场同时出现。",
      "5. 不要使用混响、回声、EQ、压缩、母带等后期制作或音频工程术语。",
      "6. 避免\"普通、正常、外国\"等缺少具体参考的模糊词。",
      "7. 保留用户原本想要的音色方向，不要改成完全不同的声音。",
      "",
      `用户原文：${voiceDescription}`
    ].join("\n");

    const userContent = customPrompt
      ? customPrompt.replace(/\{voiceDescription\}/g, voiceDescription)
      : defaultUserContent;

    const payload: MimoChatPayload = {
      model: llm.modelName,
      messages: [
        {
          role: "system",
          content: customPrompt
            ? "只输出润色后的音色描述，不要解释，不要使用 Markdown。"
            : "你是专业的 TTS 音色设计提示词编辑。你的任务是把用户粗略的音色描述润色为适合 mimo-v2.5-tts-voicedesign 模型的 voice design prompt。只输出润色后的音色描述，不要解释，不要使用 Markdown。"
        },
        {
          role: "user",
          content: userContent
        }
      ],
      temperature: 0.45,
      top_p: 0.9
    };

    const upstreamResponse = await fetch(`${llm.baseUrl}/chat/completions`, {
      method: "POST",
      headers: buildLlmHeaders(llm.apiKey),
      body: JSON.stringify(payload)
    });

    const responseText = await upstreamResponse.text();
    const elapsedMs = Date.now() - startedAt;
    const parsed = parseJson(responseText);

    if (!upstreamResponse.ok) {
      return res.status(upstreamResponse.status).json({
        error: "MiMo voice design optimization request failed.",
        status: upstreamResponse.status,
        elapsedMs,
        details: parsed ?? responseText
      });
    }

    const optimizedText = extractMessageContent(parsed);
    if (!optimizedText) {
      return res.status(502).json({
        error: "MiMo response did not include choices[0].message.content.",
        elapsedMs,
        details: parsed
      });
    }

    res.json({
      optimizedText: optimizedText.trim(),
      elapsedMs
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/workspaces", async (_req, res, next) => {
  try {
    // 只读 index.json，不加载完整 workspace 文件，防止 OOM
    const indexPath = path.join(workspacesDir, "index.json");
    let index: WorkspaceIndex;
    try {
      const raw = await readFile(indexPath, "utf-8");
      index = JSON.parse(raw) as WorkspaceIndex;
    } catch {
      index = { activeWorkspaceId: null, workspaces: [] };
    }
    res.json({
      activeWorkspaceId: index.activeWorkspaceId,
      workspaces: index.workspaces
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/workspaces/:id", async (req, res, next) => {
  try {
    // 直接读取单个 workspace 文件，避免加载所有 workspace 导致内存溢出
    const filePath = path.join(workspacesDir, `${req.params.id}.json`);
    let workspace: StoredWorkspace;
    try {
      const raw = await readFile(filePath, "utf-8");
      workspace = normalizeStoredWorkspace(JSON.parse(raw));
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
      if (code === "ENOENT") {
        return res.status(404).json({ error: "Workspace not found." });
      }
      throw error;
    }

    // 解析音频文件引用为 data URL（音频存在独立文件中防止 OOM）
    // 当 excludeAudio=true 时跳过产品音频解析，用于轮询进度等场景，避免内存溢出
    // 角色音色引用数据量小，始终解析
    const excludeAudio = req.query.excludeAudio === "true";
    if (!excludeAudio) {
      await resolveWorkspaceAudioUrls(workspace);
    } else if (workspace.type === "audiobook") {
      await resolveCharacterAudioUrlsOnly(workspace as StoredAudiobookWorkspace);
    }
    // excludeAudio=true 时产品音频保持为文件引用格式，角色音色已解析为 data URL

    res.json(workspace);
  } catch (error) {
    next(error);
  }
});

// 获取单个产品的音频数据（按需加载，避免一次性加载所有音频导致 OOM）
app.get("/api/audiobook/:workspaceId/products/:productId/audio", async (req, res, next) => {
  try {
    const filePath = path.join(workspacesDir, `${req.params.workspaceId}.json`);
    let workspace: StoredWorkspace;
    try {
      const raw = await readFile(filePath, "utf-8");
      workspace = normalizeStoredWorkspace(JSON.parse(raw));
    } catch {
      return res.status(404).json({ error: "工作区不存在。" });
    }

    if (workspace.type !== "audiobook") {
      return res.status(400).json({ error: "不是有声书工作区。" });
    }

    const audiobook = workspace as StoredAudiobookWorkspace;
    let targetProduct: AudiobookProduct | undefined;
    for (const chapter of audiobook.chapters) {
      targetProduct = chapter.products.find((p) => p.id === req.params.productId);
      if (targetProduct) break;
    }

    if (!targetProduct) {
      return res.status(404).json({ error: "产品不存在。" });
    }

    if (!targetProduct.audioDataUrl) {
      return res.status(404).json({ error: "音频尚未生成。" });
    }

    // 解析音频数据
    const audioDataUrl = await resolveAudioDataUrl(targetProduct.audioDataUrl);
    if (!audioDataUrl) {
      return res.status(404).json({ error: "音频文件不存在。" });
    }

    res.json({ audioDataUrl });
  } catch (error) {
    next(error);
  }
});

app.post("/api/workspaces", async (req, res, next) => {
  try {
    const now = new Date().toISOString();
    const workspace: StoredBoardWorkspace = {
      id: createId("board"),
      type: "board",
      name: normalizeWorkspaceName(req.body?.name),
      createdAt: now,
      updatedAt: now,
      nodes: Array.isArray(req.body?.nodes) ? req.body.nodes : [],
      edges: Array.isArray(req.body?.edges) ? req.body.edges : [],
      stashItems: Array.isArray(req.body?.stashItems) ? req.body.stashItems : [],
      viewport: req.body?.viewport
    };

    await addWorkspaceToIndex(workspace);
    res.status(201).json(workspace);
  } catch (error) {
    next(error);
  }
});

app.post("/api/workspaces/smart", upload.single("voice"), async (req: Request, res: Response, next: NextFunction) => {
  const startedAt = Date.now();

  try {
    const sceneDescription = String(req.body?.sceneDescription || "").trim();
    const script = String(req.body?.script || "").trim();
    const scriptSegments = splitScriptSegments(script);
    const hasReferenceAudio = Boolean(req.file);

    const voiceMime = req.file ? resolveVoiceMimeType(req.file) : null;
    if (req.file && !voiceMime) {
      return res.status(400).json({
        error: "Unsupported audio type. Please upload an mp3, m4a/mp4 audio, or wav file.",
        receivedMimeType: req.file.mimetype,
        fileName: req.file.originalname
      });
    }

    if (!sceneDescription) {
      return res.status(400).json({ error: "Scene description is required." });
    }

    if (scriptSegments.length === 0) {
      return res.status(400).json({ error: "Script must include at least one paragraph. Use ---- to separate paragraphs." });
    }

    const llm = await getLlmConfig(req);
    if (!llm.apiKey) {
      return res.status(500).json({
        error: "MIMO_API_KEY is not configured. Copy .env.example to .env and set your key."
      });
    }

    const customSmartPrompt = await getCustomPrompt("audiobook-smart-workspace");

    const payload: MimoChatPayload = {
      model: llm.modelName,
      messages: [
        {
          role: "system",
          content: customSmartPrompt
            ? "必须输出严格 JSON，不要使用 Markdown，不要输出解释。"
            : hasReferenceAudio
              ? "你是专业的中文有声内容导演和工作流策划助手。你只根据用户给出的整体场景描述和逐段台词，为每段生成短标题和适合语音克隆 TTS 的语音风格文本。语音风格文本主要描述整体氛围、情绪、角色状态和表达质感，不要写具体台词的停顿、重音或逐句朗读指令。必须输出严格 JSON，不要使用 Markdown，不要输出解释。"
              : "你是专业的中文有声内容导演、TTS 音色设计师和工作流策划助手。用户没有提供参考音频，你需要设计一个贯穿全片的统一音色，并为每段生成短标题和语音风格文本。每段应尽可能保持同一音色，只在语速、情绪和表达氛围上根据段落变化。必须输出严格 JSON，不要使用 Markdown，不要输出解释。"
        },
        {
          role: "user",
          content: hasReferenceAudio
            ? buildSmartWorkspacePrompt(sceneDescription, scriptSegments, customSmartPrompt)
            : buildSmartVoiceDesignWorkspacePrompt(sceneDescription, scriptSegments, customSmartPrompt)
        }
      ],
      temperature: 0.35,
      top_p: 0.9
    };

    const upstreamResponse = await fetch(`${llm.baseUrl}/chat/completions`, {
      method: "POST",
      headers: buildLlmHeaders(llm.apiKey),
      body: JSON.stringify(payload)
    });

    const responseText = await upstreamResponse.text();
    const elapsedMs = Date.now() - startedAt;
    const parsed = parseJson(responseText);

    if (!upstreamResponse.ok) {
      return res.status(upstreamResponse.status).json({
        error: "MiMo smart workspace request failed.",
        status: upstreamResponse.status,
        elapsedMs,
        details: parsed ?? responseText
      });
    }

    const content = extractMessageContent(parsed);
    if (!content) {
      return res.status(502).json({
        error: "MiMo response did not include choices[0].message.content.",
        elapsedMs,
        details: parsed
      });
    }

    const plan = parseSmartWorkspacePlan(content);
    if (!plan) {
      return res.status(502).json({
        error: "MiMo response was not valid smart workspace JSON.",
        elapsedMs,
        details: content
      });
    }

    const segments = normalizeSmartWorkspaceSegments(plan, scriptSegments.length);
    if (!segments) {
      return res.status(502).json({
        error: "MiMo smart workspace segment count did not match the script paragraphs.",
        expected: scriptSegments.length,
        details: plan
      });
    }

    const workspace = createSmartWorkspace({
      workspaceName: normalizeWorkspaceName(plan.workspaceName || `智能画板 ${new Date().toLocaleString("zh-CN", { hour12: false })}`),
      sceneDescription,
      scriptSegments,
      segments,
      file: req.file,
      voiceMime,
      voiceDescription: String(plan.voiceDescription || "").trim()
    });

    await addWorkspaceToIndex(workspace);
    res.status(201).json(workspace);
  } catch (error) {
    next(error);
  }
});

app.put("/api/workspaces/:id", async (req, res, next) => {
  try {
    const updated = await updateWorkspace(req.params.id, (current) => {
      const now = new Date().toISOString();

      if (current.type === "novel") {
        const now2 = new Date().toISOString();
        const np = current.novelProject;
        if (req.body?.novelProject) {
          const patch = req.body.novelProject;
          Object.assign(np, patch);
          np.updatedAt = now2;
        }
        return {
          ...current,
          name: normalizeWorkspaceName(req.body?.name ?? current.name),
          updatedAt: now2,
          novelProject: np
        };
      }

      if (current.type === "audiobook") {
        const chapter = getActiveAudiobookChapter(current);
        const isGenerating = chapter.products.some((product) => product.status === "pending" || product.status === "generating");
        const hasBaseUpdatedAt = typeof req.body?.baseUpdatedAt === "string";
        const isStaleSave = hasBaseUpdatedAt && req.body.baseUpdatedAt !== current.updatedAt;
        let nextCharacters = current.characters;
        if (!isStaleSave && Array.isArray(req.body?.characters)) {
          // 合并前端传来的 characters 元数据与服务端已有的音频数据
          const storedCharMap = new Map(current.characters.map((c) => [c.id, c]));
          const mergedCharacters = req.body.characters.map((char: Record<string, unknown>) => {
            const stored = storedCharMap.get(char.id as string);
            return {
              ...char,
              voiceDataUrl: char.voiceDataUrl ?? stored?.voiceDataUrl ?? null,
              referenceAudioDataUrl: char.referenceAudioDataUrl ?? stored?.referenceAudioDataUrl ?? undefined
            };
          });
          nextCharacters = ensureNarratorCharacter(mergedCharacters as AudiobookCharacter[]);
        }
        if (!isStaleSave) {
          chapter.novelText = String(req.body?.novelText ?? chapter.novelText);
          chapter.characterHints = String(req.body?.characterHints ?? chapter.characterHints);
          chapter.segments = Array.isArray(req.body?.segments) ? req.body.segments : chapter.segments;
          if (isGenerating) {
            // 生成中不覆盖 products
          } else if (Array.isArray(req.body?.products)) {
            // 合并前端传来的 products 元数据与服务端已有的 audioDataUrl
            const storedProducts = chapter.products;
            const storedAudioMap = new Map(storedProducts.map((p) => [p.id, p.audioDataUrl]));
            chapter.products = req.body.products.map((product: Record<string, unknown>) => ({
              ...product,
              audioDataUrl: product.audioDataUrl ?? storedAudioMap.get(product.id as string) ?? null
            }));
          }
          chapter.phase = isGenerating ? "generation" : req.body?.phase ?? chapter.phase;
          chapter.updatedAt = now;
        }
        current.characters = nextCharacters;
        syncAudiobookWorkspaceFromChapter(current, chapter);
        return {
          ...current,
          name: normalizeWorkspaceName(req.body?.name ?? current.name),
          updatedAt: now,
          phase: isGenerating ? "generation" : isStaleSave ? current.phase : current.phase
        };
      }

      return {
        ...current,
        name: normalizeWorkspaceName(req.body?.name ?? current.name),
        updatedAt: now,
        nodes: Array.isArray(req.body?.nodes) ? req.body.nodes : current.nodes,
        edges: Array.isArray(req.body?.edges) ? req.body.edges : current.edges,
        stashItems: Array.isArray(req.body?.stashItems) ? req.body.stashItems : current.stashItems,
        viewport: req.body?.viewport ?? current.viewport
      };
    });
    res.json(updated);
  } catch (error) {
    next(error);
  }
});

app.delete("/api/workspaces/:id", async (req, res, next) => {
  try {
    // 先检查文件是否存在
    const filePath = path.join(workspacesDir, `${req.params.id}.json`);
    try {
      await readFile(filePath, "utf-8");
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
      if (code === "ENOENT") {
        return res.status(404).json({ error: "Workspace not found." });
      }
      throw error;
    }

    await removeWorkspaceFromIndex(req.params.id);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});

// ====== 有声书 API ======

app.post("/api/audiobook", async (req, res, next) => {
  try {
    const now = new Date().toISOString();
    const novelText = String(req.body?.novelText || "").trim();
    const characterHints = String(req.body?.characterHints || "").trim();

    if (!novelText) {
      return res.status(400).json({ error: "小说原文不能为空。" });
    }

    const llm = await getLlmConfig(req);
    const segmentedLines = await segmentNovelText(novelText, llm);
    const segBase = Date.now();
    const segments: AudiobookSegment[] = segmentedLines.map((line, index) => ({
      id: `seg-${segBase.toString(36)}-${index}`,
      text: line.text,
      characterId: null,
      characterName: line.isSoundEffect ? "音效" : line.speaker,
      emotion: line.emotion,
      isAutoAnnotated: !!line.emotion || line.isSoundEffect,
      isSoundEffect: line.isSoundEffect
    }));
    const chapter: AudiobookChapter = {
      id: createId("chapter"),
      title: String(req.body?.chapterTitle || "章节 1"),
      novelText,
      characterHints,
      segments,
      products: [],
      phase: "character-creation",
      createdAt: now,
      updatedAt: now
    };

    const workspace: StoredAudiobookWorkspace = {
      id: `book-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      type: "audiobook",
      name: req.body?.name || `有声书 ${new Date().toLocaleString("zh-CN", { hour12: false })}`,
      createdAt: now,
      updatedAt: now,
      activeChapterId: chapter.id,
      novelText,
      characterHints,
      characters: [createAudiobookNarrator(now)],
      segments,
      products: [],
      phase: "character-creation",
      chapters: [chapter]
    };

    await addWorkspaceToIndex(workspace);
    res.status(201).json(workspace);
  } catch (error) {
    next(error);
  }
});

app.post("/api/audiobook/:id/chapters", async (req, res, next) => {
  try {
    let workspace: StoredWorkspace;
    try {
      workspace = await readSingleWorkspace(req.params.id);
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
      if (code === "ENOENT") {
        return res.status(404).json({ error: "有声书工作区不存在。" });
      }
      throw error;
    }
    if (workspace.type !== "audiobook") {
      return res.status(404).json({ error: "有声书工作区不存在。" });
    }

    const novelText = String(req.body?.novelText || "").trim();
    const characterHints = String(req.body?.characterHints || "").trim();
    if (!novelText) {
      return res.status(400).json({ error: "小说原文不能为空。" });
    }

    const llm = await getLlmConfig(req);
    const segmentedLines = await segmentNovelText(novelText, llm);
    const narrator = workspace.characters.find((c) => c.roleType === "narrator" || c.name === "旁白");

    const now = new Date().toISOString();
    const chapter: AudiobookChapter = {
      id: createId("chapter"),
      title: String(req.body?.title || `章节 ${workspace.chapters.length + 1}`),
      novelText,
      characterHints,
      segments: segmentedLines.map((line, index) => {
        let characterId: string | null = null;
        let characterName: string;
        if (line.isSoundEffect) {
          characterName = "音效";
        } else if (line.speaker === "旁白") {
          characterName = narrator?.name || "旁白";
          characterId = narrator?.id || null;
        } else {
          const matched = findAudiobookCharacterByNameOrAlias(workspace, line.speaker);
          characterId = matched?.id || null;
          characterName = matched?.name || line.speaker;
        }
        return {
          id: `seg-${Date.now().toString(36)}-${index}`,
          text: line.text,
          characterId,
          characterName,
          emotion: line.emotion,
          isAutoAnnotated: !!line.emotion || line.isSoundEffect,
          isSoundEffect: line.isSoundEffect
        };
      }),
      products: [],
      phase: "character-creation",
      createdAt: now,
      updatedAt: now
    };
    workspace.chapters.push(chapter);
    workspace.activeChapterId = chapter.id;
    syncAudiobookWorkspaceFromChapter(workspace, chapter);
    workspace.updatedAt = now;
    await writeSingleWorkspaceAndUpdateIndex(workspace);
    res.status(201).json({ workspace, chapter });
  } catch (error) {
    next(error);
  }
});

app.put("/api/audiobook/:id/chapters/:chapterId", async (req, res, next) => {
  try {
    let workspace: StoredWorkspace;
    try {
      workspace = await readSingleWorkspace(req.params.id);
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
      if (code === "ENOENT") {
        return res.status(404).json({ error: "有声书工作区不存在。" });
      }
      throw error;
    }
    if (workspace.type !== "audiobook") {
      return res.status(404).json({ error: "有声书工作区不存在。" });
    }

    const chapter = workspace.chapters.find((item) => item.id === req.params.chapterId);
    if (!chapter) {
      return res.status(404).json({ error: "章节不存在。" });
    }

    const nextNovelText = typeof req.body?.novelText === "string" ? req.body.novelText.trim() : chapter.novelText;
    const shouldResegment = nextNovelText !== chapter.novelText;
    if (shouldResegment && !nextNovelText) {
      return res.status(400).json({ error: "小说原文不能为空。" });
    }

    if (shouldResegment) {
      const llm = await getLlmConfig(req);
      const segmentedLines = await segmentNovelText(nextNovelText, llm);
      const narrator = workspace.characters.find((c) => c.roleType === "narrator" || c.name === "旁白");
      chapter.novelText = nextNovelText;
      chapter.segments = segmentedLines.map((line, index) => {
        let characterId: string | null = null;
        let characterName: string;
        if (line.isSoundEffect) {
          characterName = "音效";
        } else if (line.speaker === "旁白") {
          characterName = narrator?.name || "旁白";
          characterId = narrator?.id || null;
        } else {
          const matched = findAudiobookCharacterByNameOrAlias(workspace, line.speaker);
          characterId = matched?.id || null;
          characterName = matched?.name || line.speaker;
        }
        return {
          id: `seg-${Date.now().toString(36)}-${index}`,
          text: line.text,
          characterId,
          characterName,
          emotion: line.emotion,
          isAutoAnnotated: !!line.emotion || line.isSoundEffect,
          isSoundEffect: line.isSoundEffect
        };
      });
      chapter.products = [];
      chapter.phase = "character-creation";
    }

    chapter.title = String(req.body?.title || chapter.title);
    chapter.characterHints = typeof req.body?.characterHints === "string" ? req.body.characterHints : chapter.characterHints;
    chapter.updatedAt = new Date().toISOString();
    workspace.activeChapterId = chapter.id;
    syncAudiobookWorkspaceFromChapter(workspace, chapter);
    workspace.updatedAt = chapter.updatedAt;
    await writeSingleWorkspaceAndUpdateIndex(workspace);
    res.json({ workspace, chapter });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/audiobook/:id/chapters/:chapterId", async (req, res, next) => {
  try {
    let workspace: StoredWorkspace;
    try {
      workspace = await readSingleWorkspace(req.params.id);
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
      if (code === "ENOENT") {
        return res.status(404).json({ error: "有声书工作区不存在。" });
      }
      throw error;
    }
    if (workspace.type !== "audiobook") {
      return res.status(404).json({ error: "有声书工作区不存在。" });
    }

    if (workspace.chapters.length <= 1) {
      return res.status(400).json({ error: "至少需要保留一个章节。" });
    }

    const chapterIndex = workspace.chapters.findIndex((item) => item.id === req.params.chapterId);
    if (chapterIndex === -1) {
      return res.status(404).json({ error: "章节不存在。" });
    }

    workspace.chapters.splice(chapterIndex, 1);

    if (workspace.activeChapterId === req.params.chapterId) {
      workspace.activeChapterId = workspace.chapters[0].id;
    }
    syncAudiobookWorkspaceFromChapter(workspace);
    workspace.updatedAt = new Date().toISOString();
    await writeSingleWorkspaceAndUpdateIndex(workspace);
    res.json({ workspace });
  } catch (error) {
    next(error);
  }
});

app.post("/api/audiobook/:id/chapters/:chapterId/activate", async (req, res, next) => {
  try {
    let workspace: StoredWorkspace;
    try {
      workspace = await readSingleWorkspace(req.params.id);
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
      if (code === "ENOENT") {
        return res.status(404).json({ error: "有声书工作区不存在。" });
      }
      throw error;
    }
    if (workspace.type !== "audiobook") {
      return res.status(404).json({ error: "有声书工作区不存在。" });
    }
    const chapter = workspace.chapters.find((item) => item.id === req.params.chapterId);
    if (!chapter) {
      return res.status(404).json({ error: "章节不存在。" });
    }
    syncAudiobookWorkspaceFromChapter(workspace, chapter);
    workspace.updatedAt = new Date().toISOString();
    await writeSingleWorkspaceAndUpdateIndex(workspace);
    res.json({ workspace, chapter });
  } catch (error) {
    next(error);
  }
});

app.post("/api/audiobook/:id/characters", upload.single("voice"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    let workspace: StoredWorkspace;
    try {
      workspace = await readSingleWorkspace(req.params.id);
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
      if (code === "ENOENT") {
        return res.status(404).json({ error: "有声书工作区不存在。" });
      }
      throw error;
    }
    if (workspace.type !== "audiobook") {
      return res.status(404).json({ error: "有声书工作区不存在。" });
    }

    const name = String(req.body?.name || "").trim();
    if (!name) {
      return res.status(400).json({ error: "角色名称不能为空。" });
    }

    const voiceMime = req.file ? resolveVoiceMimeType(req.file) : null;
    if (req.file && !voiceMime) {
      return res.status(400).json({ error: "仅支持 mp3、m4a/mp4 或 wav 参考音频。" });
    }

    // 保存参考音频到文件，避免内联 base64 导致 OOM
    let referenceAudioDataUrl: string | undefined;
    if (req.file && voiceMime) {
      const rawDataUrl = `data:${voiceMime};base64,${req.file.buffer.toString("base64")}`;
      const tempId = `ref-${Date.now().toString(36)}`;
      referenceAudioDataUrl = await saveAudioToFile(req.params.id, tempId, rawDataUrl);
    }
    const rawRoleType = String(req.body?.roleType || "");
    const requestedRoleType: AudiobookCharacter["roleType"] | "" =
      rawRoleType === "narrator" || rawRoleType === "protagonist" || rawRoleType === "supporting" || rawRoleType === "custom"
        ? rawRoleType
        : "";
    const existingNarrator = (requestedRoleType === "narrator" || name === "旁白")
      ? workspace.characters.find((item) => item.roleType === "narrator" || item.name === "旁白")
      : undefined;
    if (existingNarrator) {
      existingNarrator.aliases = String(req.body?.aliases || "").split(/[,，、;；\n]/).map((item) => item.trim()).filter(Boolean);
      existingNarrator.voiceTraits = String(req.body?.voiceTraits || existingNarrator.voiceTraits);
      existingNarrator.personality = String(req.body?.personality || existingNarrator.personality);
      existingNarrator.voiceDescription = String(req.body?.voiceDescription || existingNarrator.voiceDescription);
      existingNarrator.voiceSource = referenceAudioDataUrl ? "manualClone" : "manualDesign";
      existingNarrator.voiceMode = referenceAudioDataUrl ? "cloned" : "designed";
      if (referenceAudioDataUrl) {
        existingNarrator.voiceDataUrl = referenceAudioDataUrl;
        existingNarrator.referenceAudioDataUrl = referenceAudioDataUrl;
        existingNarrator.referenceAudioFileName = req.file?.originalname;
        existingNarrator.referenceAudioMimeType = voiceMime ?? undefined;
        existingNarrator.voiceStatus = "ready";
        existingNarrator.voiceError = undefined;
        existingNarrator.isVoiceLocked = true;
      }
      workspace.characters = ensureNarratorCharacter(workspace.characters);
      workspace.updatedAt = new Date().toISOString();
      await writeSingleWorkspaceAndUpdateIndex(workspace);
      return res.json({ character: existingNarrator, characters: workspace.characters });
    }

    const character = normalizeAudiobookCharacter({
      id: createId("char"),
      name,
      roleType: requestedRoleType || undefined,
      aliases: String(req.body?.aliases || "").split(/[,，、;；\n]/).map((item) => item.trim()).filter(Boolean),
      voiceSource: referenceAudioDataUrl ? "manualClone" : "manualDesign",
      voiceMode: referenceAudioDataUrl ? "cloned" : "designed",
      gender: req.body?.gender,
      age: req.body?.age,
      voiceTraits: req.body?.voiceTraits,
      personality: req.body?.personality,
      voiceDescription: req.body?.voiceDescription,
      voiceDataUrl: referenceAudioDataUrl ?? null,
      voiceStatus: referenceAudioDataUrl ? "ready" : "pending",
      referenceAudioDataUrl,
      referenceAudioFileName: req.file?.originalname,
      referenceAudioMimeType: voiceMime ?? undefined,
      isVoiceLocked: Boolean(referenceAudioDataUrl)
    });

    workspace.characters = ensureNarratorCharacter([...workspace.characters, character]);
    workspace.updatedAt = new Date().toISOString();
    await writeSingleWorkspaceAndUpdateIndex(workspace);
    await resolveCharacterAudioUrls(character);
    res.status(201).json({ character, characters: workspace.characters });
  } catch (error) {
    next(error);
  }
});

app.put("/api/audiobook/:id/characters/:charId", upload.single("voice"), async (req: Request, res: Response, next: NextFunction) => {
  try {
    // 保存参考音频到文件，避免内联 base64 导致 OOM
    const voiceMime = req.file ? resolveVoiceMimeType(req.file) : null;
    if (req.file && !voiceMime) {
      return res.status(400).json({ error: "仅支持 mp3、m4a/mp4 或 wav 参考音频。" });
    }
    let voiceFileRef: string | undefined;
    if (req.file && voiceMime) {
      const rawDataUrl = `data:${voiceMime};base64,${req.file.buffer.toString("base64")}`;
      voiceFileRef = await saveAudioToFile(String(req.params.id), `voice-${String(req.params.charId)}`, rawDataUrl);
    }

    const updatedCharacter = await updateAudiobookCharacter(String(req.params.id), String(req.params.charId), (target) => {
      if (!target.isSystem) {
        target.name = String(req.body?.name || target.name).trim() || target.name;
        const nextRoleType = String(req.body?.roleType || "");
        if (nextRoleType === "narrator" || nextRoleType === "protagonist" || nextRoleType === "supporting" || nextRoleType === "custom") {
          target.roleType = nextRoleType;
        }
      }
      target.aliases = typeof req.body?.aliases === "string"
        ? String(req.body.aliases).split(/[,，、;；\n]/).map((item: string) => item.trim()).filter(Boolean)
        : target.aliases;
      target.gender = req.body?.gender ?? target.gender;
      target.age = req.body?.age ?? target.age;
      target.voiceTraits = req.body?.voiceTraits ?? target.voiceTraits;
      target.personality = req.body?.personality ?? target.personality;
      target.voiceDescription = req.body?.voiceDescription ?? target.voiceDescription;
      target.isVoiceLocked = req.body?.isVoiceLocked === "true" || req.body?.isVoiceLocked === true;
      if (voiceFileRef) {
        target.voiceSource = "manualClone";
        target.voiceMode = "cloned";
        target.voiceDataUrl = voiceFileRef;
        target.referenceAudioDataUrl = voiceFileRef;
        target.referenceAudioFileName = req.file?.originalname;
        target.referenceAudioMimeType = voiceMime!;
        target.voiceStatus = "ready";
        target.voiceError = undefined;
        target.isVoiceLocked = true;
      }
    });
    await resolveCharacterAudioUrls(updatedCharacter);
    res.json({ character: updatedCharacter });
  } catch (error) {
    next(error);
  }
});

app.post("/api/audiobook/:id/characters/analyze", async (req, res, next) => {
  try {
    let workspace: StoredWorkspace;
    try {
      workspace = await readSingleWorkspace(req.params.id);
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
      if (code === "ENOENT") {
        return res.status(404).json({ error: "有声书工作区不存在。" });
      }
      throw error;
    }
    if (workspace.type !== "audiobook") {
      return res.status(404).json({ error: "有声书工作区不存在。" });
    }

    const llm = await getLlmConfig(req);
    if (!llm.apiKey) {
      return res.status(500).json({ error: "MIMO_API_KEY is not configured." });
    }
    const chapter = getActiveAudiobookChapter(workspace);

    const customPrompt = await getCustomPrompt("audiobook-character-analysis");
    let systemPrompt: string;
    let userMessage: string;

    if (customPrompt) {
      // 自定义模板是完整的用户提示词，包含变量占位符
      userMessage = customPrompt
        .replace(/\{characterHints\}/g, chapter.characterHints || "（无）")
        .replace(/\{novelText\}/g, chapter.novelText);
      systemPrompt = "只输出严格JSON，不要Markdown，不要解释。JSON结构：{\"characters\":[{\"name\":\"string\",\"personality\":\"string\",\"voiceDescription\":\"string\"}]}";
    } else {
      systemPrompt = `你是一位专业的有声书制作导演和角色分析师。
你的任务是从小说原文中识别出所有出场人物，并为每个人物生成音色描述。

要求：
1. 识别原文中所有有台词或明确出场的人物，忽略仅一笔带过的背景人物。
2. 对每个人物，综合用户提供的背景信息和原文描写，给出：
   - name：角色名（使用原文中的名字）
   - personality：2-3句话的性格/气质描述，用于指导朗读表演
   - voiceDescription：1-3句话的音色描述，必须适合TTS音色设计模型，只描述人物基本信息和稳定声音特征，包含：性别与年龄段、身份/气质、声音质感（如浑厚/清亮/沙哑/甜美）。不要描述语速、节奏、情感、语气或表演状态。
3. voiceDescription不要使用混响、回声、EQ等音频工程术语。
4. 如果用户已提供某角色的背景信息，voiceDescription必须与之一致，不要自行修改性别或年龄。
5. voiceDescription必须是静态音色设定，不要写"沉稳地""焦急地""缓慢地""快速地"等朗读指导。
6. "旁白/叙述者"不要作为角色列出，旁白将在合成阶段单独处理。

只输出严格JSON，不要Markdown，不要解释。
JSON结构：{"characters":[{"name":"string","personality":"string","voiceDescription":"string"}]}`;
      userMessage = `用户提供的关键人物背景信息：
${chapter.characterHints || "（无）"}

小说原文：
${chapter.novelText}

请分析出场人物并生成音色描述。`;
    }

    const payload = buildLlmPayload(llm.modelName, [
        { role: "system", content: systemPrompt },
        { role: "user", content: userMessage }
      ], { temperature: 0.35, top_p: 0.9 });

    let upstreamResponse;
    try {
      upstreamResponse = await fetch(`${llm.baseUrl}/chat/completions`, {
        method: "POST",
        headers: buildLlmHeaders(llm.apiKey),
        body: JSON.stringify(payload)
      });
    } catch (fetchError) {
      const detail = fetchError instanceof Error ? fetchError.message : String(fetchError);
      return res.status(502).json({ error: `无法连接LLM服务 (${llm.baseUrl})，请检查LLM服务是否已启动。`, details: detail });
    }

    const responseText = await upstreamResponse.text();
    if (!upstreamResponse.ok) {
      return res.status(upstreamResponse.status).json({ error: "LLM调用失败", details: responseText });
    }

    const parsed = parseJson(responseText) as MimoResponse;
    const content = parsed?.choices?.[0]?.message?.content;
    if (!content) {
      return res.status(502).json({ error: "LLM返回内容为空", raw: responseText });
    }

    let charactersData: { name: string; personality: string; voiceDescription: string }[];
    try {
      const cleaned = content.replace(/```json?\s*/g, "").replace(/```\s*/g, "").trim();
      const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
      charactersData = jsonMatch ? JSON.parse(jsonMatch[0]).characters : JSON.parse(cleaned).characters;
    } catch {
      return res.status(502).json({ error: "无法解析LLM返回的JSON", raw: content });
    }

    if (!Array.isArray(charactersData)) {
      return res.status(502).json({ error: "LLM返回格式错误：缺少characters数组", raw: content });
    }

    // 匹配用户hints中的角色信息
    const hintsLines = chapter.characterHints.split("\n").filter(Boolean);
    const hintMap = new Map<string, { gender: string; age: string; voiceTraits: string }>();
    for (const line of hintsLines) {
      const parts = line.split(/[,，、;；]/).map((s: string) => s.trim());
      if (parts.length >= 1) {
        const name = parts[0];
        hintMap.set(name, {
          gender: parts[1] || "",
          age: parts[2] || "",
          voiceTraits: parts.slice(3).join("、")
        });
      }
    }

    const nextCharacters = ensureNarratorCharacter(workspace.characters);
    for (const c of charactersData) {
      const hint = hintMap.get(c.name);
      const matched = nextCharacters.find((character) =>
        character.name === c.name || character.aliases.includes(c.name)
      );
      if (matched) {
        matched.personality = c.personality || matched.personality;
        if (!matched.isVoiceLocked && !matched.voiceDataUrl) {
          matched.gender = hint?.gender || matched.gender;
          matched.age = hint?.age || matched.age;
          matched.voiceTraits = hint?.voiceTraits || matched.voiceTraits;
          matched.voiceDescription = c.voiceDescription || matched.voiceDescription;
        }
        continue;
      }
      nextCharacters.push({
        id: `char-${Date.now().toString(36)}-${nextCharacters.length}`,
        name: c.name,
        roleType: nextCharacters.length === 1 ? "protagonist" : "supporting",
        aliases: [],
        voiceSource: "analysis",
        voiceMode: "designed",
        isVoiceLocked: false,
        gender: hint?.gender || "",
        age: hint?.age || "",
        voiceTraits: hint?.voiceTraits || "",
        personality: c.personality,
        voiceDescription: c.voiceDescription,
        voiceSampleText: undefined,
        voiceDataUrl: null,
        voiceStatus: "pending" as const
      });
    }

    workspace.characters = nextCharacters;
    chapter.phase = "character-creation";
    chapter.updatedAt = new Date().toISOString();
    syncAudiobookWorkspaceFromChapter(workspace, chapter);
    workspace.updatedAt = new Date().toISOString();
    await writeSingleWorkspaceAndUpdateIndex(workspace);

    res.json({ characters: workspace.characters, chapter });
  } catch (error) {
    next(error);
  }
});

app.post("/api/audiobook/:id/characters/:charId/voice", async (req, res, next) => {
  try {
    let workspace: StoredWorkspace;
    try {
      workspace = await readSingleWorkspace(req.params.id);
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
      if (code === "ENOENT") {
        return res.status(404).json({ error: "有声书工作区不存在。" });
      }
      throw error;
    }
    if (workspace.type !== "audiobook") {
      return res.status(404).json({ error: "有声书工作区不存在。" });
    }

    const character = workspace.characters.find((c) => c.id === req.params.charId);
    if (!character) {
      return res.status(404).json({ error: "角色不存在。" });
    }

    const { apiKey, apiEndpoint } = getApiConfig(req);
    if (!apiKey) {
      return res.status(500).json({ error: "MIMO_API_KEY is not configured." });
    }

    const llm = await getLlmConfig(req);

    if (character.voiceMode === "cloned" && character.referenceAudioDataUrl) {
      const updatedCharacter = await updateAudiobookCharacter(req.params.id, req.params.charId, (target) => {
        target.voiceDataUrl = character.referenceAudioDataUrl || target.voiceDataUrl;
        target.voiceStatus = "ready";
        target.voiceError = undefined;
        target.isVoiceLocked = true;
      });
      await resolveCharacterAudioUrls(updatedCharacter);
      return res.json({ character: updatedCharacter });
    }

    await updateAudiobookCharacter(req.params.id, req.params.charId, (target) => {
      target.voiceStatus = "generating";
      target.voiceError = undefined;
    });

    let optimizedVoiceDescription: string;
    try {
      optimizedVoiceDescription = await optimizeAudiobookCharacterVoiceDescription(character, llm);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "音色描述优化失败";
      const updatedCharacter = await updateAudiobookCharacter(req.params.id, req.params.charId, (target) => {
        target.voiceStatus = "error";
        target.voiceError = errorMessage;
      });
      return res.status(502).json({ error: updatedCharacter.voiceError });
    }

    if (optimizedVoiceDescription && optimizedVoiceDescription !== character.voiceDescription) {
      character.voiceDescription = optimizedVoiceDescription;
      await updateAudiobookCharacter(req.params.id, req.params.charId, (target) => {
        target.voiceDescription = optimizedVoiceDescription;
      });
    }

    const testText = await generateAudiobookCharacterVoiceSampleText(workspace, character, llm);
    const payload: MimoVoiceDesignPayload = {
      model: "mimo-v2.5-tts-voicedesign",
      messages: [
        { role: "user", content: optimizedVoiceDescription || character.voiceDescription },
        { role: "assistant", content: testText }
      ],
      audio: { format: "wav" }
    };

    const upstreamResponse = await fetch(apiEndpoint, {
      method: "POST",
      headers: { "api-key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    const responseText = await upstreamResponse.text();
    if (!upstreamResponse.ok) {
      const errorMessage = `音色生成失败：HTTP ${upstreamResponse.status}`;
      const updatedCharacter = await updateAudiobookCharacter(req.params.id, req.params.charId, (target) => {
        target.voiceStatus = "error";
        target.voiceError = errorMessage;
      });
      return res.status(upstreamResponse.status).json({ error: updatedCharacter.voiceError, details: responseText });
    }

    const audioData = extractAudioData(parseJson(responseText));
    if (!audioData) {
      const errorMessage = "音色生成失败：响应中没有音频数据";
      const updatedCharacter = await updateAudiobookCharacter(req.params.id, req.params.charId, (target) => {
        target.voiceStatus = "error";
        target.voiceError = errorMessage;
      });
      return res.status(502).json({ error: updatedCharacter.voiceError });
    }

    // 保存音色音频到文件，避免内联 base64 导致 OOM
    const voiceDataUrl = `data:audio/wav;base64,${audioData}`;
    const voiceFileRef = await saveAudioToFile(req.params.id, `voice-${req.params.charId}`, voiceDataUrl);

    const updatedCharacter = await updateAudiobookCharacter(req.params.id, req.params.charId, (target) => {
      target.voiceDataUrl = voiceFileRef;
      target.voiceSampleText = testText;
      target.voiceStatus = "ready";
      target.voiceError = undefined;
    });

    await resolveCharacterAudioUrls(updatedCharacter);
    res.json({ character: updatedCharacter });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/audiobook/:id/characters/:charId", async (req, res, next) => {
  try {
    let workspace: StoredWorkspace;
    try {
      workspace = await readSingleWorkspace(req.params.id);
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
      if (code === "ENOENT") {
        return res.status(404).json({ error: "有声书工作区不存在。" });
      }
      throw error;
    }
    if (workspace.type !== "audiobook") {
      return res.status(404).json({ error: "有声书工作区不存在。" });
    }

    const character = workspace.characters.find((c) => c.id === req.params.charId);
    if (!character) {
      return res.status(404).json({ error: "角色不存在。" });
    }

    if (character.isSystem) {
      return res.status(400).json({ error: "系统角色（旁白）不可删除。" });
    }

    workspace.characters = workspace.characters.filter((c) => c.id !== req.params.charId);
    workspace.updatedAt = new Date().toISOString();
    await writeSingleWorkspaceAndUpdateIndex(workspace);

    res.json({ characters: workspace.characters });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/audiobook/:id/characters/:charId/voice", async (req, res, next) => {
  try {
    let workspace: StoredWorkspace;
    try {
      workspace = await readSingleWorkspace(req.params.id);
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
      if (code === "ENOENT") {
        return res.status(404).json({ error: "有声书工作区不存在。" });
      }
      throw error;
    }
    if (workspace.type !== "audiobook") {
      return res.status(404).json({ error: "有声书工作区不存在。" });
    }

    const character = workspace.characters.find((c) => c.id === req.params.charId);
    if (!character) {
      return res.status(404).json({ error: "角色不存在。" });
    }

    character.voiceDataUrl = null;
    character.voiceStatus = "pending";
    character.voiceError = undefined;
    workspace.updatedAt = new Date().toISOString();
    await writeSingleWorkspaceAndUpdateIndex(workspace);

    res.json({ character });
  } catch (error) {
    next(error);
  }
});

app.post("/api/audiobook/:id/annotate", async (req, res, next) => {
  try {
    let workspace: StoredWorkspace;
    try {
      workspace = await readSingleWorkspace(req.params.id);
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
      if (code === "ENOENT") {
        return res.status(404).json({ error: "有声书工作区不存在。" });
      }
      throw error;
    }
    if (workspace.type !== "audiobook") {
      return res.status(404).json({ error: "有声书工作区不存在。" });
    }

    const chapter = getActiveAudiobookChapter(workspace);
    const narrator = workspace.characters.find((c) => c.roleType === "narrator" || c.name === "旁白");
    const parsedLines = parseNovelTextWithRegex(chapter.novelText);
    const now = Date.now();

    chapter.segments = parsedLines.map((line, index) => {
      let characterId: string | null = null;
      let characterName: string;

      if (line.isSoundEffect) {
        characterName = "音效";
      } else if (line.speaker === "旁白") {
        characterName = narrator?.name || "旁白";
        characterId = narrator?.id || null;
      } else {
        const matchedChar = findAudiobookCharacterByNameOrAlias(workspace, line.speaker);
        characterId = matchedChar?.id || null;
        characterName = matchedChar?.name || line.speaker;
      }

      return {
        id: `seg-${now.toString(36)}-${index}`,
        text: line.text,
        characterId,
        characterName,
        emotion: line.emotion,
        isAutoAnnotated: true,
        isSoundEffect: line.isSoundEffect
      };
    });

    chapter.phase = "annotation";
    chapter.updatedAt = new Date().toISOString();
    syncAudiobookWorkspaceFromChapter(workspace, chapter);
    workspace.updatedAt = new Date().toISOString();
    await writeSingleWorkspaceAndUpdateIndex(workspace);

    res.json({ segments: chapter.segments, chapter });
  } catch (error) {
    next(error);
  }
});

app.put("/api/audiobook/:id/segments/:segId", async (req, res, next) => {
  try {
    let workspace: StoredWorkspace;
    try {
      workspace = await readSingleWorkspace(req.params.id);
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
      if (code === "ENOENT") {
        return res.status(404).json({ error: "有声书工作区不存在。" });
      }
      throw error;
    }
    if (workspace.type !== "audiobook") {
      return res.status(404).json({ error: "有声书工作区不存在。" });
    }

    const chapter = getActiveAudiobookChapter(workspace);
    const segment = chapter.segments.find((s) => s.id === req.params.segId);
    if (!segment) {
      return res.status(404).json({ error: "段落不存在。" });
    }

    segment.characterId = req.body?.characterId ?? segment.characterId;
    segment.characterName = req.body?.characterName ?? segment.characterName;
    segment.emotion = req.body?.emotion ?? segment.emotion;
    segment.isAutoAnnotated = false;
    chapter.updatedAt = new Date().toISOString();
    syncAudiobookWorkspaceFromChapter(workspace, chapter);
    workspace.updatedAt = new Date().toISOString();
    await writeSingleWorkspaceAndUpdateIndex(workspace);

    res.json({ segment });
  } catch (error) {
    next(error);
  }
});

app.post("/api/audiobook/:id/generate", async (req, res, next) => {
  try {
    let workspace: StoredWorkspace;
    try {
      workspace = await readSingleWorkspace(req.params.id);
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
      if (code === "ENOENT") {
        return res.status(404).json({ error: "有声书工作区不存在。" });
      }
      throw error;
    }
    if (workspace.type !== "audiobook") {
      return res.status(404).json({ error: "有声书工作区不存在。" });
    }

    const { apiKey, apiEndpoint } = getApiConfig(req);
    if (!apiKey) {
      return res.status(500).json({ error: "MIMO_API_KEY is not configured." });
    }

    const chapter = getActiveAudiobookChapter(workspace);
    const hasInProgressProducts = chapter.products.some((product) => product.status === "pending" || product.status === "generating");
    if (hasInProgressProducts) {
      const products = activeAudiobookGenerationJobs.has(req.params.id)
        ? chapter.products
        : await updateAudiobookProducts(req.params.id, (targetWorkspace) => {
          const targetChapter = getActiveAudiobookChapter(targetWorkspace);
          const now = new Date().toISOString();
          for (const product of targetChapter.products) {
            if (product.status === "generating") {
              product.status = "pending";
              product.error = undefined;
              product.elapsedMs = undefined;
              product.createdAt = now;
            }
          }
          targetChapter.phase = "generation";
          targetChapter.updatedAt = now;
          syncAudiobookWorkspaceFromChapter(targetWorkspace, targetChapter);
          return targetChapter.products.map((product) => ({ ...product }));
        });

      startAudiobookGenerationJob(req.params.id, apiKey, apiEndpoint);
      return res.status(202).json({ products, running: true });
    }

    const products = await updateAudiobookProducts(req.params.id, (targetWorkspace) => {
      const charMap = new Map(targetWorkspace.characters.map((c) => [c.id, c]));
      const targetChapter = getActiveAudiobookChapter(targetWorkspace);
      const now = new Date().toISOString();
      targetChapter.products = targetChapter.segments
        .filter((seg) => !seg.isSoundEffect)
        .map((seg) => {
          const character = seg.characterId ? charMap.get(seg.characterId) : undefined;
          return {
            id: `prod-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            segmentId: seg.id,
            characterId: seg.characterId,
            characterName: character?.name || seg.characterName || "未绑定角色",
            text: seg.text,
            instruction: seg.emotion || "自然地朗读",
            audioDataUrl: null,
            status: "pending" as const,
            createdAt: now,
            synthesisMethod: "voiceClone" as const
          };
        });
      targetChapter.phase = "generation";
      targetChapter.updatedAt = now;
      syncAudiobookWorkspaceFromChapter(targetWorkspace, targetChapter);
      return targetChapter.products.map((product) => ({ ...product }));
    });

    startAudiobookGenerationJob(req.params.id, apiKey, apiEndpoint);
    res.status(202).json({ products, running: true });
  } catch (error) {
    next(error);
  }
});

app.post("/api/audiobook/:id/products/:productId/retry", async (req, res, next) => {
  try {
    const { apiKey, apiEndpoint } = getApiConfig(req);
    if (!apiKey) {
      return res.status(500).json({ error: "MIMO_API_KEY is not configured." });
    }

    let product = await updateAudiobookProduct(req.params.id, req.params.productId, (target) => {
      target.status = "generating";
      target.audioDataUrl = null;
      target.error = undefined;
      target.elapsedMs = undefined;
      target.createdAt = new Date().toISOString();
    });

    if (!product) {
      return res.status(404).json({ error: "产物不存在或已被替换。" });
    }

    // 从 segment 同步最新的角色绑定（用户可能在生成后修改了 segment 的角色分配）
    const synced = await syncProductCharacterFromSegment(req.params.id, product);
    if (synced.characterId !== product.characterId || synced.characterName !== product.characterName) {
      await updateAudiobookProduct(req.params.id, product.id, (target) => {
        target.characterId = synced.characterId;
        target.characterName = synced.characterName;
      });
      product = { ...product, characterId: synced.characterId, characterName: synced.characterName };
      console.log(`[retry] synced character: ${product.characterId} (${product.characterName})`);
    }

    // characterId 为空时，尝试按名称查找角色并回补 ID
    if (!product.characterId && product.characterName) {
      const resolved = await getAudiobookCharacterSnapshot(req.params.id, null, product.characterName);
      if (resolved) {
        await updateAudiobookProduct(req.params.id, product.id, (target) => {
          target.characterId = resolved.id;
        });
        product = { ...product, characterId: resolved.id };
      }
    }

    // 调试日志：检查角色音色状态
    const character = await getAudiobookCharacterSnapshot(req.params.id, product.characterId, product.characterName);
    console.log(`[retry] product=${product.id}, characterId=${product.characterId}, characterName=${product.characterName}, characterFound=${!!character}, hasVoiceData=${!!character?.voiceDataUrl}, voiceStatus=${character?.voiceStatus}`);

    const startMs = Date.now();
    try {
      const audioDataUrl = await synthesizeAudiobookProduct(req.params.id, product, apiKey, apiEndpoint);
      const fileRef = await saveAudioToFile(req.params.id, product.id, audioDataUrl);
      const updatedProduct = await updateAudiobookProduct(req.params.id, product.id, (target) => {
        target.audioDataUrl = fileRef;
        target.status = "ready";
        target.error = undefined;
        target.elapsedMs = Date.now() - startMs;
      });
      // 解析文件引用为 data URL，避免前端收到 file:// 引用
      if (updatedProduct?.audioDataUrl?.startsWith(AUDIO_FILE_PREFIX)) {
        updatedProduct.audioDataUrl = await resolveAudioDataUrl(updatedProduct.audioDataUrl);
      }
      res.json({ product: updatedProduct });
    } catch (error) {
      console.error(`[retry] synthesis failed for product=${product.id}:`, error instanceof Error ? error.message : error);
      const updatedProduct = await updateAudiobookProduct(req.params.id, product.id, (target) => {
        target.status = "error";
        target.error = error instanceof Error ? error.message : "生成失败";
        target.elapsedMs = Date.now() - startMs;
      });
      res.status(500).json({ product: updatedProduct, error: updatedProduct?.error });
    }
  } catch (error) {
    next(error);
  }
});

// ====== 小说创作 API ======

app.post("/api/novel", async (req, res, next) => {
  try {
    const now = new Date().toISOString();
    const title = String(req.body?.title || "").trim() || `新小说 ${new Date().toLocaleString("zh-CN", { hour12: false })}`;

    const novelProject: NovelProject = {
      id: createId("novel"),
      title,
      type: "novel",
      inspiration: String(req.body?.inspiration || ""),
      intro: String(req.body?.intro || ""),
      characters: [],
      outline: String(req.body?.outline || ""),
      chapters: [],
      narratorStyle: undefined,
      segments: undefined,
      createdAt: now,
      updatedAt: now
    };

    const workspace: StoredNovelWorkspace = {
      id: novelProject.id,
      type: "novel",
      name: title,
      createdAt: now,
      updatedAt: now,
      novelProject
    };

    await addWorkspaceToIndex(workspace);
    res.status(201).json(workspace);
  } catch (error) {
    next(error);
  }
});

/** 导入已有纯文本小说 */
app.post("/api/novel/import", async (req, res, next) => {
  try {
    const now = new Date().toISOString();
    const title = String(req.body?.title || "").trim() || "导入的小说";
    const content = String(req.body?.content || "").trim();

    if (!content) {
      return res.status(400).json({ error: "小说内容不能为空。" });
    }

    // 按空行分段，自动识别章节
    const lines = content.split("\n");
    const chapters: NovelChapter[] = [];
    let currentChapter: { title: string; content: string[] } | null = null;

    for (const line of lines) {
      // 识别章节标题（支持多种格式）
      const chapterMatch = line.match(/^(?:第[一二三四五六七八九十百千万\d]+[章节回卷]|Chapter\s+\d+|CHAPTER\s+\d+)[\s:：]*(.*)$/i);
      if (chapterMatch) {
        if (currentChapter && currentChapter.content.length > 0) {
          chapters.push({
            id: createId("chapter"),
            title: currentChapter.title,
            summary: "",
            content: currentChapter.content.join("\n").trim(),
            order: chapters.length
          });
        }
        currentChapter = {
          title: line.trim(),
          content: []
        };
      } else if (currentChapter) {
        currentChapter.content.push(line);
      } else {
        // 没有章节标记前，创建一个默认章节
        if (!currentChapter) {
          currentChapter = { title: "正文", content: [] };
        }
        currentChapter.content.push(line);
      }
    }
    // 最后一个章节
    if (currentChapter && currentChapter.content.length > 0) {
      chapters.push({
        id: createId("chapter"),
        title: currentChapter.title,
        summary: "",
        content: currentChapter.content.join("\n").trim(),
        order: chapters.length
      });
    }

    // 如果没有识别到章节，把全部内容作为一个章节
    if (chapters.length === 0) {
      chapters.push({
        id: createId("chapter"),
        title: "全部内容",
        summary: "",
        content: content,
        order: 0
      });
    }

    const novelProject: NovelProject = {
      id: createId("novel"),
      title,
      type: "novel",
      inspiration: "",
      intro: "",
      characters: [],
      outline: "",
      chapters,
      narratorStyle: undefined,
      segments: undefined,
      createdAt: now,
      updatedAt: now
    };

    const workspace: StoredNovelWorkspace = {
      id: novelProject.id,
      type: "novel",
      name: title,
      createdAt: now,
      updatedAt: now,
      novelProject
    };

    await addWorkspaceToIndex(workspace);
    res.status(201).json(workspace);
  } catch (error) {
    next(error);
  }
});

/** 解析带标注的小说文本，生成结构化语段 */
function parseNovelSegments(text: string, characters: NovelCharacter[], chapterId: string): NovelSegment[] {
  const lines = text.split("\n").filter((line) => line.trim());
  const segments: NovelSegment[] = [];
  const speakerMap = new Map(characters.map((c) => [c.name, c.id]));

  for (const line of lines) {
    const match = line.match(/^\[([^\]]+)\]\s*(.+)$/);
    if (!match) {
      // 无标记的行视为旁白续段或新旁白段
      if (segments.length > 0 && segments[segments.length - 1].chapterId === chapterId) {
        if (segments[segments.length - 1].type === "narration") {
          segments[segments.length - 1].text += "\n" + line;
        } else {
          segments.push({
            id: `seg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            type: "narration",
            speaker: "旁白",
            text: line,
            chapterId,
            order: segments.length
          });
        }
      }
      continue;
    }

    const [, tag, content] = match;
    const parts = tag.split("|");
    const speaker = parts[0].trim();
    const emotion = parts[1]?.trim();
    const style = parts[2]?.trim();

    const isNarration = speaker === "旁白" || speaker === "叙述";
    segments.push({
      id: `seg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      type: isNarration ? "narration" : "dialogue",
      speaker: isNarration ? "旁白" : speaker,
      characterId: isNarration ? undefined : speakerMap.get(speaker),
      text: content.replace(/^["""]|["""]$/g, ""),
      emotion,
      style,
      chapterId,
      order: segments.length
    });
  }

  return segments;
}

/** 检查是否存在同名有声书工作区，返回章节变更状态 */
app.get("/api/novel/:id/export-audiobook/check", async (req, res, next) => {
  try {
    // 读取小说工作区
    let novelWs: StoredWorkspace;
    try {
      novelWs = await readSingleWorkspace(req.params.id);
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
      if (code === "ENOENT") {
        return res.status(404).json({ error: "小说工作区不存在。" });
      }
      throw error;
    }
    if (novelWs.type !== "novel") {
      return res.status(404).json({ error: "小说工作区不存在。" });
    }

    const np = novelWs.novelProject;
    const expectedName = `${np.title} - 有声书`;

    // 从 index 中查找同名有声书工作区
    const indexPath = path.join(workspacesDir, "index.json");
    let index: WorkspaceIndex;
    try {
      const raw = await readFile(indexPath, "utf-8");
      index = JSON.parse(raw) as WorkspaceIndex;
    } catch {
      index = { activeWorkspaceId: null, workspaces: [] };
    }

    const existingIndexItem = index.workspaces.find(
      (w) => w.type === "audiobook" && w.name === expectedName
    );

    let existingWs: StoredAudiobookWorkspace | undefined;
    if (existingIndexItem) {
      try {
        const raw = await readFile(path.join(workspacesDir, `${existingIndexItem.id}.json`), "utf-8");
        existingWs = normalizeStoredWorkspace(JSON.parse(raw)) as StoredAudiobookWorkspace;
      } catch {
        // 文件不存在，忽略
      }
    }

    // 构建章节变更状态
    const chapters = np.chapters.map((ch) => {
      let isNew = true;
      let isModified = false;

      if (existingWs) {
        const existingChapter = existingWs.chapters.find((ec) => ec.id === ch.id);
        if (existingChapter) {
          isNew = false;
          isModified = existingChapter.novelText !== ch.content;
        }
      }

      return {
        id: ch.id,
        title: ch.title || "未命名章节",
        order: ch.order,
        charCount: (ch.content || "").replace(/\s/g, "").length,
        isNew,
        isModified,
      };
    });

    res.json({
      existingWorkspace: existingWs
        ? { id: existingWs.id, name: existingWs.name }
        : null,
      chapters,
    });
  } catch (error) {
    next(error);
  }
});

/** 从小说项目创建或增量更新有声书工作区 */
app.post("/api/novel/:id/export-audiobook", async (req, res, next) => {
  try {
    let novelWs: StoredWorkspace;
    try {
      novelWs = await readSingleWorkspace(req.params.id);
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
      if (code === "ENOENT") {
        return res.status(404).json({ error: "小说工作区不存在。" });
      }
      throw error;
    }
    if (novelWs.type !== "novel") {
      return res.status(404).json({ error: "小说工作区不存在。" });
    }

    const np = novelWs.novelProject;
    const now = new Date().toISOString();
    const body = req.body as { mode?: "new" | "merge"; targetWorkspaceId?: string; chapterIds?: string[] } | undefined;
    const isMerge = body?.mode === "merge" && body?.targetWorkspaceId;

    // ---- 通用：将小说角色转换为有声书角色格式 ----
    function buildCharacters(): AudiobookCharacter[] {
      const chars: AudiobookCharacter[] = [];

      // 旁白角色
      chars.push({
        id: createId("narrator"),
        name: "旁白",
        roleType: "narrator",
        aliases: ["叙述者", "Narrator"],
        voiceSource: np.narratorStyle?.voiceDescription ? "manualDesign" : "analysis",
        voiceMode: np.narratorStyle?.mode === "clone" ? "cloned" : "designed",
        isSystem: true,
        isVoiceLocked: false,
        gender: "",
        age: "",
        voiceTraits: "自然、清晰的中文旁白音色，适合长篇叙述。",
        personality: "负责小说叙述、场景描写和人物动作说明。",
        voiceDescription: np.narratorStyle?.voiceDescription || "自然、清晰的中文旁白音色，声音稳定耐听，适合长篇小说叙述。",
        voiceDataUrl: np.narratorStyle?.voiceSample || null,
        voiceStatus: np.narratorStyle?.voiceSample ? "ready" : "pending",
        referenceAudioDataUrl: np.narratorStyle?.referenceAudio,
        referenceAudioMimeType: np.narratorStyle?.mode === "clone" ? "audio/wav" : undefined
      });

      // 小说角色
      for (const char of np.characters) {
        const vc = char.voiceConfig;
        chars.push({
          id: char.id,
          name: char.name,
          roleType: char.role === "主角" ? "protagonist" : char.role === "旁白" ? "narrator" : "supporting",
          aliases: [],
          voiceSource: vc?.mode === "clone" ? "manualClone" : vc?.voiceDescription ? "manualDesign" : "analysis",
          voiceMode: vc?.mode === "clone" ? "cloned" : "designed",
          isSystem: false,
          isVoiceLocked: false,
          gender: char.gender,
          age: char.age,
          voiceTraits: vc?.defaultStyle || char.personality,
          personality: char.personality,
          voiceDescription: vc?.voiceDescription || "",
          voiceDataUrl: vc?.voiceSample || null,
          voiceStatus: vc?.voiceSample ? "ready" : "pending",
          referenceAudioDataUrl: vc?.referenceAudio,
          referenceAudioFileName: vc?.referenceAudioFileName,
          referenceAudioMimeType: vc?.referenceAudioMimeType
        });
      }
      return chars;
    }

    // ---- 通用：将单个小说章节转换为有声书章节 ----
    function buildChapter(chapter: NovelChapter): AudiobookChapter {
      let segments: NovelSegment[];
      if (chapter.segments && chapter.segments.length > 0) {
        segments = chapter.segments;
      } else if (np.segments && np.segments.length > 0) {
        segments = np.segments.filter((s) => s.chapterId === chapter.id);
      } else {
        segments = parseNovelSegments(chapter.content, np.characters, chapter.id);
      }

      const audiobookSegments: AudiobookSegment[] = segments.map((seg) => ({
        id: seg.id,
        text: seg.text,
        characterId: seg.characterId || null,
        characterName: seg.speaker,
        emotion: seg.emotion || "",
        style: seg.style || undefined,
        isAutoAnnotated: !!seg.emotion,
        isSoundEffect: false
      }));

      return {
        id: chapter.id,
        title: chapter.title,
        novelText: chapter.content,
        characterHints: np.characters.map((c) => `${c.name}：${c.personality}`).join("\n"),
        segments: audiobookSegments,
        products: [],
        phase: "character-creation",
        createdAt: now,
        updatedAt: now
      };
    }

    // ========== 增量更新模式 ==========
    if (isMerge) {
      let targetWs: StoredWorkspace;
      try {
        targetWs = await readSingleWorkspace(body!.targetWorkspaceId!);
      } catch (error) {
        const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
        if (code === "ENOENT") {
          return res.status(404).json({ error: "目标有声书工作区不存在。" });
        }
        throw error;
      }
      if (targetWs.type !== "audiobook") {
        return res.status(404).json({ error: "目标有声书工作区不存在。" });
      }

      const selectedChapterIds = new Set(body!.chapterIds || []);
      if (selectedChapterIds.size === 0) {
        return res.status(400).json({ error: "请至少选择一个要更新的章节。" });
      }

      // 更新/追加选中的章节
      let updatedCount = 0;
      let addedCount = 0;

      for (const chapter of np.chapters) {
        if (!selectedChapterIds.has(chapter.id)) continue;

        const newAbChapter = buildChapter(chapter);
        const existingIdx = targetWs.chapters.findIndex((ec) => ec.id === chapter.id);

        if (existingIdx >= 0) {
          // 保留已有的 products（已生成的音频），更新其他字段
          newAbChapter.products = targetWs.chapters[existingIdx].products;
          newAbChapter.createdAt = targetWs.chapters[existingIdx].createdAt;
          // 如果已有章节有更高级的 phase，保留
          const phaseOrder = ["character-creation", "annotation", "generation"] as const;
          const existingPhaseIdx = phaseOrder.indexOf(targetWs.chapters[existingIdx].phase);
          const newPhaseIdx = phaseOrder.indexOf(newAbChapter.phase);
          if (existingPhaseIdx > newPhaseIdx) {
            newAbChapter.phase = targetWs.chapters[existingIdx].phase;
          }
          targetWs.chapters[existingIdx] = newAbChapter;
          updatedCount++;
        } else {
          targetWs.chapters.push(newAbChapter);
          addedCount++;
        }
      }

      // 合并角色：更新已有角色的非 voice 字段，添加新角色
      const newChars = buildCharacters();
      for (const newChar of newChars) {
        const existingChar = targetWs.characters.find((c) =>
          c.id === newChar.id
          || (newChar.roleType === "narrator" && c.roleType === "narrator")
          || (newChar.name === "旁白" && c.name === "旁白")
        );
        if (existingChar) {
          // 保留 voice 相关状态，更新其他字段
          existingChar.name = newChar.name;
          existingChar.gender = newChar.gender;
          existingChar.age = newChar.age;
          existingChar.personality = newChar.personality;
          existingChar.voiceTraits = newChar.voiceTraits;
          existingChar.roleType = newChar.roleType;
          // 只在 voice 未 ready 时更新 voiceDescription
          if (existingChar.voiceStatus !== "ready") {
            existingChar.voiceDescription = newChar.voiceDescription;
            existingChar.voiceSource = newChar.voiceSource;
            existingChar.voiceMode = newChar.voiceMode;
          }
        } else {
          targetWs.characters.push(newChar);
        }
      }

      targetWs.updatedAt = now;
      syncAudiobookWorkspaceFromChapter(targetWs);

      await writeSingleWorkspaceAndUpdateIndex(targetWs);
      await resolveWorkspaceAudioUrls(targetWs);

      return res.status(200).json({
        workspace: targetWs,
        summary: {
          chaptersUpdated: updatedCount,
          chaptersAdded: addedCount,
          mode: "merge" as const
        }
      });
    }

    // ========== 新建模式（原有逻辑） ==========
    const audiobookCharacters = buildCharacters();

    // 保存角色音色到文件，避免内联 base64 导致 OOM
    const audiobookId = createId("book");
    for (const char of audiobookCharacters) {
      if (char.voiceDataUrl?.startsWith("data:")) {
        try {
          char.voiceDataUrl = await saveAudioToFile(audiobookId, `voice-${char.id}`, char.voiceDataUrl);
        } catch (e) {
          console.warn(`[export] Failed to extract voice for character ${char.id}:`, e instanceof Error ? e.message : e);
        }
      }
      if (char.referenceAudioDataUrl?.startsWith("data:")) {
        try {
          char.referenceAudioDataUrl = await saveAudioToFile(audiobookId, `ref-${char.id}`, char.referenceAudioDataUrl);
        } catch (e) {
          console.warn(`[export] Failed to extract reference audio for character ${char.id}:`, e instanceof Error ? e.message : e);
        }
      }
    }

    // 转换章节和语段
    const audiobookChapters: AudiobookChapter[] = [];
    for (const chapter of np.chapters) {
      audiobookChapters.push(buildChapter(chapter));
    }

    // 如果没有章节，创建一个默认章节
    if (audiobookChapters.length === 0) {
      const allContent = np.chapters.map((c) => c.content).join("\n\n");
      const segments = parseNovelSegments(allContent, np.characters, "chapter-default");
      const audiobookSegments: AudiobookSegment[] = segments.map((seg) => ({
        id: seg.id,
        text: seg.text,
        characterId: seg.characterId || null,
        characterName: seg.speaker,
        emotion: seg.emotion || "",
        style: seg.style || undefined,
        isAutoAnnotated: !!seg.emotion,
        isSoundEffect: false
      }));
      audiobookChapters.push({
        id: createId("chapter"),
        title: "全部内容",
        novelText: allContent,
        characterHints: np.characters.map((c) => `${c.name}：${c.personality}`).join("\n"),
        segments: audiobookSegments,
        products: [],
        phase: "character-creation",
        createdAt: now,
        updatedAt: now
      });
    }

    // 创建有声书工作区
    const firstChapter = audiobookChapters[0];
    const audiobookWs: StoredAudiobookWorkspace = {
      id: audiobookId,
      type: "audiobook",
      name: `${np.title} - 有声书`,
      createdAt: now,
      updatedAt: now,
      activeChapterId: firstChapter.id,
      novelText: firstChapter.novelText,
      characterHints: firstChapter.characterHints,
      characters: audiobookCharacters,
      segments: firstChapter.segments,
      products: firstChapter.products,
      phase: firstChapter.phase,
      chapters: audiobookChapters
    };

    await addWorkspaceToIndex(audiobookWs);

    // 统计导入结果
    const totalSegments = audiobookChapters.reduce((sum, ch) => sum + ch.segments.length, 0);
    const segmentsWithEmotion = audiobookChapters.reduce(
      (sum, ch) => sum + ch.segments.filter((s) => s.emotion).length,
      0
    );
    const charactersWithVoice = audiobookCharacters.filter((c) => c.voiceStatus === "ready").length;

    await resolveWorkspaceAudioUrls(audiobookWs);
    res.status(201).json({
      workspace: audiobookWs,
      summary: {
        charactersImported: audiobookCharacters.length,
        charactersWithVoice,
        chaptersImported: audiobookChapters.length,
        segmentsImported: totalSegments,
        segmentsWithEmotion,
        narratorImported: !!np.narratorStyle?.voiceDescription,
        mode: "new" as const
      }
    });
  } catch (error) {
    next(error);
  }
});

// ====== TTS API ======

app.post("/api/tts/voicedesign", async (req: Request<unknown, unknown, VoiceDesignPayload>, res, next) => {
  const startedAt = Date.now();

  try {
    const { apiKey, apiEndpoint } = getApiConfig(req);
    if (!apiKey) {
      return res.status(500).json({
        error: "MIMO_API_KEY is not configured. Copy .env.example to .env and set your key."
      });
    }

    const voiceDescription = String(req.body?.voiceDescription || "").trim();
    const text = String(req.body?.text || "").trim();
    const instruction = String(req.body?.instruction || "").trim();
    const outputFormat = String(req.body?.format || "wav").trim();

    if (outputFormat !== "wav") {
      return res.status(400).json({ error: "Only wav output is supported in this debugger." });
    }

    if (!voiceDescription) {
      return res.status(400).json({ error: "Voice design description is required." });
    }

    if (!text) {
      return res.status(400).json({ error: "Synthesis text is required." });
    }

    const payload: MimoVoiceDesignPayload = {
      model: "mimo-v2.5-tts-voicedesign",
      messages: [
        { role: "user", content: voiceDescription },
        { role: "assistant", content: text }
      ],
      audio: {
        format: "wav"
      }
    };

    const upstreamResponse = await fetch(apiEndpoint, {
      method: "POST",
      headers: {
        "api-key": apiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });

    const responseText = await upstreamResponse.text();
    const elapsedMs = Date.now() - startedAt;
    const parsed = parseJson(responseText);

    if (!upstreamResponse.ok) {
      return res.status(upstreamResponse.status).json({
        error: "MiMo voice design request failed.",
        status: upstreamResponse.status,
        elapsedMs,
        details: parsed ?? responseText,
        request: redactVoiceDesignPayload(payload)
      });
    }

    if (!parsed) {
      return res.status(502).json({
        error: "MiMo API returned a non-JSON response.",
        elapsedMs,
        details: responseText.slice(0, 1000),
        request: redactVoiceDesignPayload(payload)
      });
    }

    const audioData = extractAudioData(parsed);
    if (!audioData) {
      return res.status(502).json({
        error: "MiMo API response did not include choices[0].message.audio.data.",
        elapsedMs,
        details: parsed,
        request: redactVoiceDesignPayload(payload)
      });
    }

    res.json({
      audioDataUrl: `data:audio/wav;base64,${audioData}`,
      fileName: `mimo-voicedesign-${new Date().toISOString().replace(/[:.]/g, "-")}.wav`,
      elapsedMs,
      request: redactVoiceDesignPayload(payload),
      response: {
        audioBytesApprox: Math.floor((audioData.length * 3) / 4),
        choiceCount: getChoiceCount(parsed)
      }
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/tts/voiceclone", upload.single("voice"), async (req: Request, res: Response, next: NextFunction) => {
  const startedAt = Date.now();

  try {
    const { apiKey, apiEndpoint } = getApiConfig(req);
    if (!apiKey) {
      return res.status(500).json({
        error: "MIMO_API_KEY is not configured. Copy .env.example to .env and set your key."
      });
    }

    const text = String(req.body.text || "").trim();
    const instruction = String(req.body.instruction || "").trim();
    const outputFormat = String(req.body.format || "wav").trim();

    if (outputFormat !== "wav") {
      return res.status(400).json({ error: "Only wav output is supported in this debugger." });
    }

    if (!text) {
      return res.status(400).json({ error: "Synthesis text is required." });
    }

    if (!req.file) {
      return res.status(400).json({ error: "A reference voice audio file is required." });
    }

    const voiceMime = resolveVoiceMimeType(req.file);
    if (!voiceMime) {
      return res.status(400).json({
        error: "Unsupported audio type. Please upload an mp3, m4a/mp4 audio, or wav file.",
        receivedMimeType: req.file.mimetype,
        fileName: req.file.originalname
      });
    }

    const audioBase64 = req.file.buffer.toString("base64");
    const payload: MimoPayload = {
      model: "mimo-v2.5-tts-voiceclone",
      messages: [
        { role: "user", content: instruction },
        { role: "assistant", content: text }
      ],
      audio: {
        format: "wav",
        voice: `data:${voiceMime};base64,${audioBase64}`
      }
    };

    const upstreamResponse = await fetch(apiEndpoint, {
      method: "POST",
      headers: {
        "api-key": apiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });

    const responseText = await upstreamResponse.text();
    const elapsedMs = Date.now() - startedAt;
    const parsed = parseJson(responseText);

    if (!upstreamResponse.ok) {
      return res.status(upstreamResponse.status).json({
        error: "MiMo API request failed.",
        status: upstreamResponse.status,
        elapsedMs,
        details: parsed ?? responseText,
        request: redactPayload(payload, req.file)
      });
    }

    if (!parsed) {
      return res.status(502).json({
        error: "MiMo API returned a non-JSON response.",
        elapsedMs,
        details: responseText.slice(0, 1000),
        request: redactPayload(payload, req.file)
      });
    }

    const audioData = extractAudioData(parsed);
    if (!audioData) {
      return res.status(502).json({
        error: "MiMo API response did not include choices[0].message.audio.data.",
        elapsedMs,
        details: parsed,
        request: redactPayload(payload, req.file)
      });
    }

    res.json({
      audioDataUrl: `data:audio/wav;base64,${audioData}`,
      fileName: `mimo-voiceclone-${new Date().toISOString().replace(/[:.]/g, "-")}.wav`,
      elapsedMs,
      request: redactPayload(payload, req.file),
      response: {
        audioBytesApprox: Math.floor((audioData.length * 3) / 4),
        choiceCount: getChoiceCount(parsed)
      }
    });
  } catch (error) {
    next(error);
  }
});

if (staticDir) {
  app.use(express.static(staticDir));
  app.get(/^(?!\/api).*/, (_req: Request, res: Response) => {
    res.sendFile(path.join(staticDir, "index.html"));
  });
}

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof multer.MulterError) {
    if (error.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({
        error: `Reference audio is too large. Maximum file size is ${formatBytes(maxAudioBytes)}.`
      });
    }

    return res.status(400).json({ error: error.message });
  }

  const message = error instanceof Error ? error.message : "Unexpected server error.";
  res.status(500).json({ error: message });
});

export async function startServer(listenPort = port, host?: string) {
  // 启动前迁移内联音频数据到文件，防止 OOM
  await migrateInlineAudio().catch((err) => {
    console.error("[migration] Inline audio migration failed:", err instanceof Error ? err.message : err);
  });

  const server = host ? app.listen(listenPort, host) : app.listen(listenPort);

  server.once("listening", () => {
    const address = server.address();
    const resolvedPort = typeof address === "object" && address ? address.port : listenPort;
    const resolvedHost = host || "localhost";
    console.log(`MiMo voice clone proxy listening on http://${resolvedHost}:${resolvedPort}`);
  });

  return server;
}

export { app };

if (process.env.MIMO_NO_AUTO_LISTEN !== "1") {
  startServer(port, "::");
}

function resolveVoiceMimeType(file: Express.Multer.File): "audio/mp3" | "audio/m4a" | "audio/wav" | null {
  const extension = file.originalname.split(".").pop()?.toLowerCase();
  const detected = detectAudioContainer(file.buffer);

  if (detected) {
    return detected;
  }

  if (extension === "mp3") {
    return "audio/mp3";
  }

  if (extension === "m4a" || extension === "mp4") {
    return "audio/m4a";
  }

  if (extension === "wav") {
    return "audio/wav";
  }

  if (file.mimetype === "audio/mpeg" || file.mimetype === "audio/mp3") {
    return "audio/mp3";
  }

  if (file.mimetype === "audio/mp4" || file.mimetype === "audio/m4a" || file.mimetype === "video/mp4") {
    return "audio/m4a";
  }

  if (file.mimetype === "audio/wav" || file.mimetype === "audio/x-wav" || file.mimetype === "audio/wave") {
    return "audio/wav";
  }

  return null;
}

function detectAudioContainer(buffer: Buffer): "audio/mp3" | "audio/m4a" | "audio/wav" | null {
  if (buffer.length < 12) {
    return null;
  }

  const first12 = buffer.subarray(0, 12).toString("latin1");
  if (first12.startsWith("RIFF") && first12.slice(8, 12) === "WAVE") {
    return "audio/wav";
  }

  if (first12.startsWith("ID3") || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)) {
    return "audio/mp3";
  }

  // MP4/M4A files expose an ftyp box near the beginning. Renaming them to .mp3 does not change this.
  if (first12.slice(4, 8) === "ftyp") {
    return "audio/m4a";
  }

  return null;
}

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

function extractAudioData(value: unknown): string | null {
  const response = value as MimoResponse;
  const data = response.choices?.[0]?.message?.audio?.data;
  return typeof data === "string" && data.length > 0 ? data : null;
}

function extractMessageContent(value: unknown): string | null {
  const response = value as MimoResponse;
  const content = response.choices?.[0]?.message?.content;
  return typeof content === "string" && content.length > 0 ? content : null;
}

async function optimizeAudiobookCharacterVoiceDescription(
  character: AudiobookCharacter,
  llm: LlmSettings
): Promise<string> {
  const customPrompt = await getCustomPrompt("audiobook-voice-description-optimize");
  const defaultSystemContent = [
    "你是专业的有声书角色音色提示词编辑。",
    "你的任务是把角色信息整理成适合 mimo-v2.5-tts-voicedesign 的音色描述。",
    "",
    "要求：",
    "1. 只描述人物基本信息和稳定声音特征：性别、年龄段、身份/气质、声音质感。",
    "2. 不要描述语速、节奏、情感、语气、场景、动作或表演状态。",
    "3. 不要使用混响、回声、EQ、压缩等音频工程术语。",
    "4. 输出1到3句中文，不要Markdown，不要解释。"
  ].join("\n");
  const defaultUserContent = [
    `角色名：${character.name}`,
    `性别：${character.gender || "未知"}`,
    `年龄：${character.age || "未知"}`,
    `人物气质：${character.personality || "未提供"}`,
    `用户音色备注：${character.voiceTraits || "未提供"}`,
    `当前音色描述：${character.voiceDescription || "未提供"}`
  ].join("\n");

  let systemContent: string;
  let userContent: string;
  if (customPrompt) {
    userContent = customPrompt
      .replace(/\{name\}/g, character.name)
      .replace(/\{gender\}/g, character.gender || "未知")
      .replace(/\{age\}/g, character.age || "未知")
      .replace(/\{personality\}/g, character.personality || "未提供")
      .replace(/\{voiceTraits\}/g, character.voiceTraits || "未提供")
      .replace(/\{voiceDescription\}/g, character.voiceDescription || "未提供");
    systemContent = "输出1到3句中文，不要Markdown，不要解释。";
  } else {
    systemContent = defaultSystemContent;
    userContent = defaultUserContent;
  }

  const payload = buildLlmPayload(llm.modelName, [
      { role: "system", content: systemContent },
      { role: "user", content: userContent }
    ], { temperature: 0.2, top_p: 0.8 });

  const upstreamResponse = await fetch(`${llm.baseUrl}/chat/completions`, {
    method: "POST",
    headers: buildLlmHeaders(llm.apiKey),
    body: JSON.stringify(payload)
  });

  const responseText = await upstreamResponse.text();
  if (!upstreamResponse.ok) {
    throw Object.assign(new Error(`音色描述优化失败：HTTP ${upstreamResponse.status}`), {
      status: upstreamResponse.status,
      details: responseText
    });
  }

  const content = extractMessageContent(parseJson(responseText));
  if (!content) {
    throw new Error("音色描述优化失败：模型返回内容为空");
  }

  return content.replace(/```(?:text|markdown)?\s*/gi, "").replace(/```\s*/g, "").trim();
}

async function generateAudiobookCharacterVoiceSampleText(
  workspace: StoredAudiobookWorkspace,
  character: AudiobookCharacter,
  llm: LlmSettings
): Promise<string> {
  const context = getCharacterNovelContext(workspace.novelText, character.name);
  const fallbackText = buildFallbackVoiceSampleText(workspace, character);
  const customPrompt = await getCustomPrompt("audiobook-voice-sample");
  const defaultSystemContent = [
    "你是专业的有声书试听台词编剧。",
    "任务：为某个角色生成一段用于 TTS 音色试听的中文台词。",
    "",
    "要求：",
    "1. 台词必须贴合小说情节、角色身份、性格和声音气质。",
    "2. 优先改写或提炼原文中该角色可能会说的话；如果原文没有直接台词，可根据上下文生成一句自然的角色台词。",
    "3. 只输出角色会说出口的内容，不要写角色名、旁白、括号、舞台说明或引号。",
    "4. 控制在20到50个汉字，适合试听音色，不要过长。",
    "5. 不要使用固定寒暄句，例如\"大家好，我是……很高兴认识你\"。",
    "",
    "只输出严格JSON，不要Markdown，不要解释。",
    "JSON结构：{\"text\":\"string\"}"
  ].join("\n");
  const defaultUserContent = [
    `角色名：${character.name}`,
    `性别：${character.gender || "未知"}`,
    `年龄：${character.age || "未知"}`,
    `人物特点：${character.personality || "未提供"}`,
    `音色描述：${character.voiceDescription || "未提供"}`,
    `用户音色备注：${character.voiceTraits || "未提供"}`,
    "",
    "小说中与该角色相关的上下文：",
    context || workspace.novelText.slice(0, 3000),
    "",
    `兜底参考句：${fallbackText}`,
    "",
    "请生成该角色的试听台词。"
  ].join("\n");

  let systemContent: string;
  let userContent: string;
  if (customPrompt) {
    userContent = customPrompt
      .replace(/\{name\}/g, character.name)
      .replace(/\{gender\}/g, character.gender || "未知")
      .replace(/\{age\}/g, character.age || "未知")
      .replace(/\{personality\}/g, character.personality || "未提供")
      .replace(/\{voiceDescription\}/g, character.voiceDescription || "未提供")
      .replace(/\{voiceTraits\}/g, character.voiceTraits || "未提供")
      .replace(/\{context\}/g, context || workspace.novelText.slice(0, 3000));
    systemContent = "只输出严格JSON，不要Markdown，不要解释。JSON结构：{\"text\":\"string\"}";
  } else {
    systemContent = defaultSystemContent;
    userContent = defaultUserContent;
  }

  const payload = buildLlmPayload(llm.modelName, [
      { role: "system", content: systemContent },
      { role: "user", content: userContent }
    ], { temperature: 0.55, top_p: 0.9 });

  try {
    const { response: upstreamResponse, text: responseText } = await fetchTextWithTimeout(`${llm.baseUrl}/chat/completions`, {
      method: "POST",
      headers: buildLlmHeaders(llm.apiKey),
      body: JSON.stringify(payload)
    }, 45000);
    if (!upstreamResponse.ok) {
      return fallbackText;
    }

    const content = extractMessageContent(parseJson(responseText));
    const parsedText = parseVoiceSampleText(content || "");
    return parsedText || fallbackText;
  } catch {
    return fallbackText;
  }
}

function getCharacterNovelContext(novelText: string, characterName: string): string {
  const paragraphs = novelText
    .split(/\n{1,}|\r{1,}/)
    .map((item) => item.trim())
    .filter(Boolean);
  const matched: string[] = [];
  for (let index = 0; index < paragraphs.length; index++) {
    if (!paragraphs[index].includes(characterName)) {
      continue;
    }

    const start = Math.max(0, index - 1);
    const end = Math.min(paragraphs.length, index + 2);
    for (let cursor = start; cursor < end; cursor++) {
      if (!matched.includes(paragraphs[cursor])) {
        matched.push(paragraphs[cursor]);
      }
    }
    if (matched.join("\n").length > 2600) {
      break;
    }
  }
  return matched.join("\n").slice(0, 3200);
}

function parseVoiceSampleText(content: string): string {
  const cleaned = content.replace(/```json?\s*/gi, "").replace(/```\s*/g, "").trim();
  const parsed = parseJson(cleaned) ?? parseJson(cleaned.match(/\{[\s\S]*\}/)?.[0] || "");
  const rawText = typeof (parsed as { text?: unknown } | null)?.text === "string"
    ? String((parsed as { text: string }).text)
    : cleaned;
  return sanitizeVoiceSampleText(rawText);
}

function buildFallbackVoiceSampleText(workspace: StoredAudiobookWorkspace, character: AudiobookCharacter): string {
  const context = getCharacterNovelContext(workspace.novelText, character.name);
  const quoted = context.match(/[""「『]([^""」』]{8,60})[""」』]/)?.[1];
  if (quoted) {
    return sanitizeVoiceSampleText(quoted) || quoted.slice(0, 50);
  }

  const trait = character.personality || character.voiceTraits || character.voiceDescription || "保持镇定";
  if (/紧张|不安|害怕|恐惧|慌/.test(trait)) {
    return "先别慌，告诉我这里到底发生了什么。";
  }
  if (/冷静|沉稳|镇定|理性/.test(trait)) {
    return "现在不是犹豫的时候，我们一步一步来。";
  }
  if (/温柔|善良|柔和|慈祥/.test(trait)) {
    return "别怕，我会陪着你把这件事弄明白。";
  }
  if (/强势|威严|严厉|果断/.test(trait)) {
    return "照我说的做，剩下的事情我来承担。";
  }
  return `${character.name}看着眼前的一切，低声说道，我知道该怎么做。`;
}

function sanitizeVoiceSampleText(value: string): string {
  return value
    .replace(/^[\s"'""‘’「」『』（）()[\]【】]+|[\s"'""‘’「」『』（）()[\]【】]+$/g, "")
    .replace(/^(台词|试听台词|text)\s*[:：]\s*/i, "")
    .replace(/\s+/g, "")
    .slice(0, 80)
    .trim();
}

function getChoiceCount(value: unknown): number {
  if (!value || typeof value !== "object" || !("choices" in value)) {
    return 0;
  }

  const choices = (value as { choices?: unknown }).choices;
  return Array.isArray(choices) ? choices.length : 0;
}

type SegmentedLine = {
  speaker: string;
  emotion: string;
  text: string;
  isSoundEffect: boolean;
};

function parseNovelTextWithRegex(novelText: string): SegmentedLine[] {
  const lines = novelText.split("\n");
  const results: SegmentedLine[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    // 音效: (【音效】：描述) or (【BGM】：描述)
    const isSoundEffect = /^[（(]\s*【/.test(trimmed) && /[】].*[)）]\s*$/.test(trimmed);
    if (isSoundEffect) {
      results.push({ speaker: "音效", emotion: "", text: trimmed, isSoundEffect: true });
      continue;
    }

    // 格式1: [角色名|情感|风格] "文本"  (小说创作格式)
    const bracketFormat = trimmed.match(/^\[(.+?)\]\s*(.+)$/);
    if (bracketFormat) {
      const tag = bracketFormat[1].trim();
      const content = bracketFormat[2].trim();
      const parts = tag.split("|");
      const speaker = parts[0].trim();
      const emotion = parts[1]?.trim() || "";
      const isNarration = speaker === "旁白" || speaker === "叙述";
      results.push({
        speaker: isNarration ? "旁白" : speaker,
        emotion,
        text: content.replace(/^["""]|["""]$/g, ""),
        isSoundEffect: false
      });
      continue;
    }

    // 格式2: 【角色名】(情感)：文本  (剧本格式)
    const speakerWithEmotion = trimmed.match(/^【(.+?)】\s*[（(]([^)）]+)[)）]\s*[：:](.*)/);
    if (speakerWithEmotion) {
      results.push({
        speaker: speakerWithEmotion[1].trim(),
        emotion: speakerWithEmotion[2].trim(),
        text: speakerWithEmotion[3].trim(),
        isSoundEffect: false
      });
      continue;
    }

    // 格式3: 【角色名】：文本  (无情感剧本格式)
    const speakerOnly = trimmed.match(/^【(.+?)】\s*[：:](.*)/);
    if (speakerOnly) {
      results.push({
        speaker: speakerOnly[1].trim(),
        emotion: "",
        text: speakerOnly[2].trim(),
        isSoundEffect: false
      });
      continue;
    }

    results.push({ speaker: "旁白", emotion: "", text: trimmed, isSoundEffect: false });
  }

  return results;
}

async function segmentAudiobookTextWithLLM(novelText: string, llm: LlmSettings): Promise<SegmentedLine[]> {
  const customPrompt = await getCustomPrompt("audiobook-segmentation");
  const defaultSystemContent = [
    "你是专业的有声书文稿切分助手。",
    "你的任务是把小说原文切分为适合后续配音生成的片段。",
    "",
    "严格规则：",
    "1. 必须遵循原文出现顺序，不能重排、改写、总结或补写。",
    "2. 每个片段只能有一个说话人。",
    "3. 不要将旁白和角色对话混为一段；旁白、每个角色的对话都要拆开。",
    "4. 如果一段文字里同时包含旁白和对话，必须拆成多个片段。",
    "5. 引号内的内容通常是角色台词；引号外的动作、神态、语气、心理、叙述说明通常是旁白，必须单独成段。",
    "6. 如果一句话中出现：台词 + 她/他/某人说道/喃喃道/问道/笑道 + 台词，必须拆成：台词、旁白、台词 三段。",
    "7. 同一角色连续说话可以合并为一段；不同角色连续对话必须拆开。",
    "8. 片段 text 必须尽量保留原文字符，只允许去掉片段首尾多余空白。",
    "9. 输出必须覆盖全部原文内容，不要遗漏。",
    "",
    "对于剧本格式的特殊处理（输入中可能出现）：",
    "- 【角色名】(情感)：台词  → speaker=角色名, emotion=情感, text=台词, isSoundEffect=false",
    "- 【角色名】：台词（无情感） → speaker=角色名, emotion=空字符串, text=台词, isSoundEffect=false",
    "- (【音效】：描述) 或 (【BGM】：描述) → speaker=音效, emotion=空字符串, text=原文, isSoundEffect=true",
    "- 无标记的纯文本 → speaker=旁白, emotion=空字符串, text=原文, isSoundEffect=false",
    "",
    "只输出严格 JSON，不要 Markdown，不要解释。",
    "JSON 结构：{\"segments\":[{\"speaker\":\"角色名或旁白或音效\",\"emotion\":\"情感或空字符串\",\"text\":\"原文片段\",\"isSoundEffect\":false}]}"
  ].join("\n");

  let systemContent: string;
  let userContent: string;
  if (customPrompt) {
    userContent = customPrompt.replace(/\{novelText\}/g, novelText);
    systemContent = "只输出严格 JSON，不要 Markdown，不要解释。JSON 结构：{\"segments\":[{\"speaker\":\"角色名或旁白或音效\",\"emotion\":\"情感或空字符串\",\"text\":\"原文片段\",\"isSoundEffect\":false}]}";
  } else {
    systemContent = defaultSystemContent;
    userContent = `请切分下面的小说原文：\n\n${novelText}`;
  }

  const payload = buildLlmPayload(llm.modelName, [
      { role: "system", content: systemContent },
      { role: "user", content: userContent }
    ], { temperature: 0.1, top_p: 0.8 });

  const upstreamResponse = await fetch(`${llm.baseUrl}/chat/completions`, {
    method: "POST",
    headers: buildLlmHeaders(llm.apiKey),
    body: JSON.stringify(payload)
  });

  const responseText = await upstreamResponse.text();
  if (!upstreamResponse.ok) {
    throw Object.assign(new Error(`文段切分失败：HTTP ${upstreamResponse.status}`), { status: upstreamResponse.status, details: responseText });
  }

  const content = extractMessageContent(parseJson(responseText));
  if (!content) {
    throw new Error("文段切分失败：模型返回内容为空");
  }

  const segments = parseSegmentationResult(content);
  if (segments.length === 0) {
    throw new Error("文段切分失败：模型没有返回有效片段");
  }

  return segments;
}

function parseSegmentationResult(content: string): SegmentedLine[] {
  const cleaned = content.replace(/```json?\s*/g, "").replace(/```\s*/g, "").trim();
  const parsed = parseJson(cleaned) ?? parseJson(cleaned.match(/\{[\s\S]*\}/)?.[0] || "");
  const rawSegments = (parsed as { segments?: AudiobookSegmentationItem[] } | null)?.segments;
  if (!Array.isArray(rawSegments)) {
    return [];
  }

  return rawSegments
    .map((item) => {
      const text = typeof item?.text === "string" ? item.text.trim() : "";
      if (!text) return null;
      return {
        speaker: typeof item?.speaker === "string" ? item.speaker.trim() : "旁白",
        emotion: typeof item?.emotion === "string" ? item.emotion.trim() : "",
        text,
        isSoundEffect: Boolean(item?.isSoundEffect)
      };
    })
    .filter(Boolean) as SegmentedLine[];
}

async function segmentNovelText(novelText: string, llm: LlmSettings | null): Promise<SegmentedLine[]> {
  if (llm?.apiKey) {
    try {
      return await segmentAudiobookTextWithLLM(novelText, llm);
    } catch {
      // LLM 失败，退化到正则解析
    }
  }
  return parseNovelTextWithRegex(novelText);
}

function redactPayload(payload: MimoPayload, file: Express.Multer.File) {
  return {
    ...payload,
    audio: {
      ...payload.audio,
      voice: `data:${resolveVoiceMimeType(file) ?? file.mimetype};base64,<${formatBytes(file.size)} reference audio omitted>`
    }
  };
}

function redactVoiceDesignPayload(payload: MimoVoiceDesignPayload) {
  return payload;
}

function formatBytes(bytes: number): string {
  const mb = bytes / 1024 / 1024;
  return `${mb.toFixed(1)} MB`;
}

function splitScriptSegments(script: string): string[] {
  return script
    .split(/\n?\s*----\s*\n?/g)
    .map((item) => item.trim())
    .filter(Boolean);
}

function buildSmartWorkspacePrompt(sceneDescription: string, scriptSegments: string[], customPrompt?: string | null): string {
  if (customPrompt) {
    const formattedSegments = scriptSegments.map((segment, index) => `第 ${index + 1} 段：\n${segment}`).join("\n\n");
    return customPrompt
      .replace(/\{sceneDescription\}/g, sceneDescription)
      .replace(/\{scriptSegments\}/g, formattedSegments);
  }
  return [
    "请为下面的有声内容台词生成智能画板分段规划。",
    "",
    "整体场景描述：",
    sceneDescription,
    "",
    "分段台词：",
    scriptSegments.map((segment, index) => `第 ${index + 1} 段：\n${segment}`).join("\n\n"),
    "",
    "输出要求：",
    "1. 只输出严格 JSON，不要 Markdown，不要代码块，不要解释。",
    "2. 不要改写台词正文；你只负责生成 workspaceName、每段 title 和 directorText。",
    "3. segments 数量必须与分段台词数量完全一致，index 从 1 开始连续递增。",
    "4. 每段 directorText 必须主要描述整体氛围、情绪基调、角色心理状态、表达质感和表演意图。",
    "5. directorText 不要引用具体台词，不要写\"在某句话后停顿\"\"重音放在某个词上\"这类逐句朗读指令。",
    "6. directorText 可以描述整体语速和语气，但不要包含具体停顿位置、具体重音位置或逐字逐句的读法。",
    "7. title 应简短，适合用作画板节点名称。",
    "",
    "JSON 结构必须是：",
    '{"workspaceName":"string","segments":[{"index":1,"title":"string","directorText":"string"}]}'
  ].join("\n");
}

function buildSmartVoiceDesignWorkspacePrompt(sceneDescription: string, scriptSegments: string[], customPrompt?: string | null): string {
  if (customPrompt) {
    const formattedSegments = scriptSegments.map((segment, index) => `第 ${index + 1} 段：\n${segment}`).join("\n\n");
    return customPrompt
      .replace(/\{sceneDescription\}/g, sceneDescription)
      .replace(/\{scriptSegments\}/g, formattedSegments);
  }
  return [
    "请为下面的有声内容台词生成智能画板分段规划。用户没有提供参考音频，后续会使用文本设计音色的方式合成每段音频。",
    "",
    "整体场景描述：",
    sceneDescription,
    "",
    "分段台词：",
    scriptSegments.map((segment, index) => `第 ${index + 1} 段：\n${segment}`).join("\n\n"),
    "",
    "输出要求：",
    "1. 只输出严格 JSON，不要 Markdown，不要代码块，不要解释。",
    "2. 不要改写台词正文；你只负责生成 workspaceName、voiceDescription、每段 title 和 directorText。",
    "3. voiceDescription 是贯穿所有片段的统一音色描述，必须适合 mimo-v2.5-tts-voicedesign 模型，输出 1 到 4 句中文。",
    "4. voiceDescription 应描述性别与年龄、声音质感、情绪/语气、语速/节奏，可适度包含角色身份、说话风格或使用场景。",
    "5. 每段应尽可能保持同一音色；voiceDescription 需要能覆盖全部片段的共同声音底色。",
    "6. segments 数量必须与分段台词数量完全一致，index 从 1 开始连续递增。",
    "7. directorText 用于记录每段建议的整体语速、表达氛围、情绪层次和表演意图；不要引用具体台词，不要写\"在某句话后停顿\"\"重音放在某个词上\"这类逐句朗读指令。",
    "8. 不要使用混响、回声、EQ、压缩、母带等后期制作或音频工程术语。",
    "9. title 应简短，适合用作画板节点名称。",
    "",
    "JSON 结构必须是：",
    '{"workspaceName":"string","voiceDescription":"string","segments":[{"index":1,"title":"string","directorText":"string"}]}'
  ].join("\n");
}

function parseSmartWorkspacePlan(content: string): SmartWorkspacePlan | null {
  const trimmed = content.trim();
  const candidates = [
    trimmed,
    trimmed.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, ""),
    trimmed.slice(trimmed.indexOf("{"), trimmed.lastIndexOf("}") + 1)
  ].filter((value) => value.trim().startsWith("{") && value.trim().endsWith("}"));

  for (const candidate of candidates) {
    const parsed = parseJson(candidate);
    if (parsed && typeof parsed === "object") {
      return parsed as SmartWorkspacePlan;
    }
  }

  return null;
}

function normalizeSmartWorkspaceSegments(plan: SmartWorkspacePlan, expectedCount: number): SmartWorkspaceSegment[] | null {
  if (!Array.isArray(plan.segments) || plan.segments.length !== expectedCount) {
    return null;
  }

  const segments = plan.segments.map((item, index) => {
    const segment = item as { index?: unknown; title?: unknown; directorText?: unknown };
    const segmentIndex = Number(segment.index);
    return {
      index: Number.isFinite(segmentIndex) ? segmentIndex : index + 1,
      title: String(segment.title || `第 ${index + 1} 段`).trim(),
      directorText: String(segment.directorText || "").trim()
    };
  });

  if (segments.some((segment, index) => segment.index !== index + 1 || !segment.title || !segment.directorText)) {
    return null;
  }

  return segments;
}

function createSmartWorkspace({
  workspaceName,
  scriptSegments,
  segments,
  file,
  voiceMime,
  voiceDescription
}: {
  workspaceName: string;
  sceneDescription: string;
  scriptSegments: string[];
  segments: SmartWorkspaceSegment[];
  file?: Express.Multer.File;
  voiceMime: "audio/mp3" | "audio/m4a" | "audio/wav" | null;
  voiceDescription: string;
}): StoredWorkspace {
  const now = new Date().toISOString();
  const workspaceId = createId("board");
  const referenceNodeId = file && voiceMime ? createId("referenceAudio") : "";
  const nodes: unknown[] = [];
  if (file && voiceMime) {
    const audioDataUrl = `data:${voiceMime};base64,${file.buffer.toString("base64")}`;
    nodes.push({
      id: referenceNodeId,
      type: "referenceAudio",
      position: { x: 40, y: 80 },
      data: {
        title: "参考音频",
        text: "声音样本",
        audio: {
          fileName: file.originalname,
          mimeType: voiceMime,
          size: file.size,
          dataUrl: audioDataUrl
        }
      }
    });
  }
  const edges: unknown[] = [];
  const designNodeId = file && voiceMime ? "" : createId("voiceDesign");
  if (!file || !voiceMime) {
    nodes.push({
      id: designNodeId,
      type: "voiceDesign",
      position: { x: 560, y: 120 },
      data: {
        title: "统一音色创造",
        instruction: voiceDescription || "自然、清晰、贴近内容场景的中文叙述音色。",
        text: ""
      }
    });
  }

  segments.forEach((segment, index) => {
    const y = 80 + index * 300;
    const segmentTitle = segment.title || `第 ${index + 1} 段`;

    if (file && voiceMime) {
      const styleNodeId = createId("voiceStyle");
      const promptNodeId = createId("prompt");
      const cloneNodeId = createId("voiceClone");
      nodes.push({
        id: styleNodeId,
        type: "voiceStyle",
        position: { x: 400, y },
        data: {
          title: `${segmentTitle} 导演`,
          text: segment.directorText
        }
      });
      nodes.push({
        id: promptNodeId,
        type: "prompt",
        position: { x: 400, y: y + 150 },
        data: {
          title: `${segmentTitle} 台词`,
          text: scriptSegments[index]
        }
      });
      nodes.push({
        id: cloneNodeId,
        type: "voiceClone",
        position: { x: 820, y: y + 60 },
        data: {
          title: `${segmentTitle} 克隆`,
          instruction: segment.directorText,
          text: scriptSegments[index]
        }
      });

      edges.push(
        createWorkflowEdge(referenceNodeId, "audio", cloneNodeId, "voice"),
        createWorkflowEdge(styleNodeId, "style", cloneNodeId, "instruction"),
        createWorkflowEdge(promptNodeId, "text", cloneNodeId, "text")
      );
      return;
    }

    const promptNodeId = createId("prompt");
    nodes.push({
      id: promptNodeId,
      type: "prompt",
      position: { x: 120, y },
      data: {
        title: `${segmentTitle} 台词`,
        text: scriptSegments[index]
      }
    });
    edges.push(createWorkflowEdge(promptNodeId, "text", designNodeId, "text"));
  });

  return {
    id: workspaceId,
    type: "board",
    name: workspaceName,
    createdAt: now,
    updatedAt: now,
    nodes,
    edges,
    stashItems: []
  };
}

function createWorkflowEdge(source: string, sourceHandle: string, target: string, targetHandle: string) {
  return {
    id: createId("edge"),
    source,
    sourceHandle,
    target,
    targetHandle,
    type: "deletable",
    animated: true,
    style: { stroke: "#c5a45d", strokeWidth: 2 }
  };
}

// ==================== 单文件读写（防止 OOM） ====================

/** 从 workspace 对象提取轻量索引元数据 */
function buildWorkspaceIndexItem(workspace: StoredWorkspace): WorkspaceIndexItem {
  const base: WorkspaceIndexItem = {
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
  return {
    ...base,
    nodeCount: workspace.nodes.length,
    edgeCount: workspace.edges.length,
    stashCount: workspace.stashItems.length
  };
}

/** 读取单个 workspace 文件，不加载其他 workspace */
async function readSingleWorkspace(workspaceId: string): Promise<StoredWorkspace> {
  const filePath = path.join(workspacesDir, `${workspaceId}.json`);
  const raw = await readFile(filePath, "utf-8");
  return normalizeStoredWorkspace(JSON.parse(raw));
}

/** 写入单个 workspace 文件并同步更新 index.json */
async function writeSingleWorkspaceAndUpdateIndex(workspace: StoredWorkspace): Promise<void> {
  await writeSingleWorkspaceNow(workspace);
  await updateIndexForWorkspace(workspace);
}

/** 更新 index.json 中指定 workspace 的元数据 */
async function updateIndexForWorkspace(workspace: StoredWorkspace): Promise<void> {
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

/** 将新 workspace 写入文件并添加到 index.json */
async function addWorkspaceToIndex(workspace: StoredWorkspace): Promise<void> {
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

/** 从 index.json 和磁盘删除指定 workspace */
async function removeWorkspaceFromIndex(workspaceId: string): Promise<void> {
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

  // 删除 workspace 文件
  const filePath = path.join(workspacesDir, `${workspaceId}.json`);
  await rm(filePath, { force: true }).catch(() => undefined);
}

async function readWorkspaceStore(): Promise<WorkspaceStore> {
  await workspaceWriteQueue;
  return readWorkspaceStoreNow();
}

async function readWorkspaceStoreNow(): Promise<WorkspaceStore> {
  await mkdir(workspacesDir, { recursive: true });

  // 尝试从新的单独文件结构读取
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

    return {
      activeWorkspaceId: index.activeWorkspaceId,
      workspaces
    };
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
    if (code !== "ENOENT") {
      throw error;
    }
  }

  // 如果新结构不存在，尝试从旧的单文件迁移
  try {
    const raw = await readFile(workspaceFilePath, "utf-8");
    const store = normalizeWorkspaceStore(parseWorkspaceStore(raw));
    await migrateToNewStorage(store);
    return store;
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
    if (code !== "ENOENT") {
      throw error;
    }

    // 创建默认工作区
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

async function migrateToNewStorage(store: WorkspaceStore): Promise<void> {
  await mkdir(workspacesDir, { recursive: true });

  // 保存每个工作区为单独文件
  for (const workspace of store.workspaces) {
    const filePath = path.join(workspacesDir, `${workspace.id}.json`);
    await writeJsonFile(filePath, workspace);
  }

  // 保存索引文件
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

async function writeWorkspaceStore(store: WorkspaceStore): Promise<void> {
  const writeOperation = workspaceWriteQueue.then(() => writeWorkspaceStoreNow(store));
  workspaceWriteQueue = writeOperation.catch(() => undefined);
  return writeOperation;
}

async function writeWorkspaceStoreNow(store: WorkspaceStore): Promise<void> {
  await mkdir(workspacesDir, { recursive: true });

  // 保存每个工作区为单独文件
  for (const workspace of store.workspaces) {
    const filePath = path.join(workspacesDir, `${workspace.id}.json`);
    await writeJsonFile(filePath, workspace);
  }

  // 保存索引文件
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

async function writeSingleWorkspaceNow(workspace: StoredWorkspace): Promise<void> {
  const filePath = path.join(workspacesDir, `${workspace.id}.json`);
  await writeJsonFile(filePath, workspace);
}

// ==================== 音频文件管理（防止 OOM） ====================

const AUDIO_FILE_PREFIX = "file://";

/**
 * 将 base64 音频数据保存为独立文件，返回文件引用路径。
 * workspace JSON 中只存引用，不存实际音频数据，避免内存溢出。
 */
async function saveAudioToFile(workspaceId: string, productId: string, dataUrl: string): Promise<string> {
  const dir = path.join(audioFilesDir, workspaceId);
  await mkdir(dir, { recursive: true });

  // 从 data:audio/wav;base64,xxx 中提取 base64 数据
  const base64Match = dataUrl.match(/^data:[^;]+;base64,(.+)$/);
  if (!base64Match) {
    throw new Error("Invalid audio data URL format");
  }

  const ext = dataUrl.includes("audio/wav") || dataUrl.includes("audio/x-wav") ? "wav" : "mp3";
  const fileName = `${productId}.${ext}`;
  const filePath = path.join(dir, fileName);

  await writeFile(filePath, base64Match[1], "utf-8");
  return `${AUDIO_FILE_PREFIX}${workspaceId}/${fileName}`;
}

/**
 * 将文件引用路径解析为 base64 data URL。
 * 如果已经是 data URL，直接返回。
 */
async function resolveAudioDataUrl(ref: string | null): Promise<string | null> {
  if (!ref || !ref.startsWith(AUDIO_FILE_PREFIX)) {
    return ref; // 已经是 data URL 或 null
  }

  const relativePath = ref.slice(AUDIO_FILE_PREFIX.length);
  const filePath = path.join(audioFilesDir, relativePath);

  try {
    const base64 = await readFile(filePath, "utf-8");
    const ext = relativePath.split(".").pop();
    const mime = ext === "mp3" ? "audio/mpeg" : "audio/wav";
    return `data:${mime};base64,${base64}`;
  } catch {
    return null; // 文件不存在
  }
}

/**
 * 批量解析 workspace 中所有产品的音频引用。
 * 用于 API 返回给客户端时，将文件引用转为 data URL。
 */
async function resolveWorkspaceAudioUrls(workspace: StoredWorkspace): Promise<void> {
  if (workspace.type !== "audiobook") return;

  const audiobook = workspace as StoredAudiobookWorkspace;

  // 解析产品音频引用
  for (const chapter of audiobook.chapters) {
    for (const product of chapter.products) {
      if (product.audioDataUrl?.startsWith(AUDIO_FILE_PREFIX)) {
        product.audioDataUrl = await resolveAudioDataUrl(product.audioDataUrl);
      }
    }
  }

  // 解析角色音色引用
  for (const character of audiobook.characters) {
    if (character.voiceDataUrl?.startsWith(AUDIO_FILE_PREFIX)) {
      character.voiceDataUrl = await resolveAudioDataUrl(character.voiceDataUrl);
    }
    if (character.referenceAudioDataUrl?.startsWith(AUDIO_FILE_PREFIX)) {
      character.referenceAudioDataUrl = await resolveAudioDataUrl(character.referenceAudioDataUrl) ?? undefined;
    }
  }
}

/**
 * 解析有声书工作区中所有角色的音频文件引用为 data URL（不解析产品音频）。
 * 用于 excludeAudio=true 时，确保角色音色可播放而产品音频按需加载。
 */
async function resolveCharacterAudioUrlsOnly(audiobook: StoredAudiobookWorkspace): Promise<void> {
  for (const character of audiobook.characters) {
    if (character.voiceDataUrl?.startsWith(AUDIO_FILE_PREFIX)) {
      character.voiceDataUrl = await resolveAudioDataUrl(character.voiceDataUrl);
    }
    if (character.referenceAudioDataUrl?.startsWith(AUDIO_FILE_PREFIX)) {
      character.referenceAudioDataUrl = await resolveAudioDataUrl(character.referenceAudioDataUrl) ?? undefined;
    }
  }
}

/**
 * 解析单个角色的音频文件引用为 data URL。
 * 用于 mutation API 返回角色数据时，避免前端收到 file:// 引用。
 */
async function resolveCharacterAudioUrls(character: AudiobookCharacter): Promise<void> {
  if (character.voiceDataUrl?.startsWith(AUDIO_FILE_PREFIX)) {
    character.voiceDataUrl = await resolveAudioDataUrl(character.voiceDataUrl);
  }
  if (character.referenceAudioDataUrl?.startsWith(AUDIO_FILE_PREFIX)) {
    character.referenceAudioDataUrl = await resolveAudioDataUrl(character.referenceAudioDataUrl) ?? undefined;
  }
}

/**
 * 启动时迁移：将 workspace JSON 中的内联 base64 音频数据提取到独立文件。
 * 只处理 audiobook 类型的工作区，迁移产品音频和角色音色。
 */
async function migrateInlineAudio(): Promise<void> {
  const indexPath = path.join(workspacesDir, "index.json");
  let index: WorkspaceIndex;
  try {
    const raw = await readFile(indexPath, "utf-8");
    index = JSON.parse(raw) as WorkspaceIndex;
  } catch {
    return; // 没有 index 文件，跳过迁移
  }

  let migratedCount = 0;

  for (const item of index.workspaces) {
    if (item.type !== "audiobook") continue;

    const filePath = path.join(workspacesDir, `${item.id}.json`);
    let raw: string;
    try {
      raw = await readFile(filePath, "utf-8");
    } catch {
      continue;
    }

    const workspace = normalizeStoredWorkspace(JSON.parse(raw));
    if (workspace.type !== "audiobook") continue;

    const audiobook = workspace as StoredAudiobookWorkspace;
    let changed = false;

    // 迁移产品音频：data: → file://
    for (const chapter of audiobook.chapters) {
      for (const product of chapter.products) {
        if (product.audioDataUrl?.startsWith("data:")) {
          try {
            product.audioDataUrl = await saveAudioToFile(item.id, product.id, product.audioDataUrl);
            changed = true;
          } catch (e) {
            console.warn(`[migration] Failed to extract audio for product ${product.id}:`, e instanceof Error ? e.message : e);
          }
        }
      }
    }

    // 迁移角色音色：data: → file://
    for (const character of audiobook.characters) {
      if (character.voiceDataUrl?.startsWith("data:")) {
        try {
          character.voiceDataUrl = await saveAudioToFile(item.id, `voice-${character.id}`, character.voiceDataUrl);
          changed = true;
        } catch (e) {
          console.warn(`[migration] Failed to extract voice for character ${character.id}:`, e instanceof Error ? e.message : e);
        }
      }
      if (character.referenceAudioDataUrl?.startsWith("data:")) {
        try {
          character.referenceAudioDataUrl = await saveAudioToFile(item.id, `ref-${character.id}`, character.referenceAudioDataUrl);
          changed = true;
        } catch (e) {
          console.warn(`[migration] Failed to extract reference audio for character ${character.id}:`, e instanceof Error ? e.message : e);
        }
      }
    }

    if (changed) {
      await writeJsonFile(filePath, workspace);
      migratedCount++;
      console.log(`[migration] Extracted inline audio from workspace: ${item.id} (${item.name})`);
    }
  }

  if (migratedCount > 0) {
    console.log(`[migration] Migrated ${migratedCount} audiobook workspace(s) with inline audio to files.`);
  }

  // 刷新 index.json，补充统计信息（characterCount、chapterCount 等）
  await refreshIndex();
}

/** 刷新 index.json，为所有 workspace 补充统计信息 */
async function refreshIndex(): Promise<void> {
  const indexPath = path.join(workspacesDir, "index.json");
  let index: WorkspaceIndex;
  try {
    const raw = await readFile(indexPath, "utf-8");
    index = JSON.parse(raw) as WorkspaceIndex;
  } catch {
    return;
  }

  let changed = false;
  for (const item of index.workspaces) {
    // 如果已有统计信息，跳过
    if (item.characterCount !== undefined || item.nodeCount !== undefined) continue;

    try {
      const raw = await readFile(path.join(workspacesDir, `${item.id}.json`), "utf-8");
      const workspace = normalizeStoredWorkspace(JSON.parse(raw));
      const enriched = buildWorkspaceIndexItem(workspace);
      Object.assign(item, enriched);
      changed = true;
    } catch {
      // 文件不存在，跳过
    }
  }

  if (changed) {
    await writeJsonFile(indexPath, index);
    console.log("[migration] Refreshed index.json with workspace statistics.");
  }
}

async function writeJsonFile(filePath: string, data: unknown): Promise<void> {
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.${workspaceWriteSequence++}.tmp`;
  await writeFile(tempPath, JSON.stringify(data, null, 2), "utf-8");
  try {
    await renameWithRetry(tempPath, filePath);
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

async function readApiSettings(): Promise<ApiSettings> {
  try {
    const raw = await readFile(settingsFilePath, "utf-8");
    return normalizeApiSettings(JSON.parse(raw));
  } catch (error) {
    const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
    if (code === "ENOENT") {
      return {};
    }
    throw error;
  }
}

async function writeApiSettings(settings: ApiSettings): Promise<void> {
  const existing = await readStoredSettings();
  const merged: StoredSettings = {
    ...existing,
    ...normalizeApiSettings(settings)
  };
  await mkdir(dataDir, { recursive: true });
  await writeJsonFile(settingsFilePath, merged);
}

async function readStoredSettings(): Promise<StoredSettings> {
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

async function writeLlmSettings(llm: LlmSettings): Promise<void> {
  const existing = await readStoredSettings();
  const merged: StoredSettings = { ...existing, llm };
  await mkdir(dataDir, { recursive: true });
  await writeJsonFile(settingsFilePath, merged);
}

function normalizeStoredSettings(value: unknown): StoredSettings {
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

  // prompts
  let prompts: StoredPromptTemplate[] = [];
  const promptsRaw = candidate.prompts;
  if (Array.isArray(promptsRaw)) {
    prompts = promptsRaw.filter((p: unknown) => {
      if (!p || typeof p !== "object") return false;
      const obj = p as Record<string, unknown>;
      return typeof obj.id === "string" && typeof obj.category === "string" && typeof obj.name === "string" && typeof obj.content === "string";
    }) as StoredPromptTemplate[];
  }

  return {
    ...(apiKey ? { apiKey } : {}),
    ...(apiEndpoint ? { apiEndpoint } : {}),
    llm,
    prompts
  };
}

function getLlmConfig(req: { headers: Record<string, string | string[] | undefined> }): Promise<LlmSettings> {
  return (async () => {
    const stored = await readStoredSettings();
    // LLM apiKey: use dedicated LLM key first, then fall back to header/global key
    const headerKey = req.headers["x-api-key"];
    const globalKey = (typeof headerKey === "string" && headerKey.trim()) ? headerKey.trim() : stored.apiKey || process.env.MIMO_API_KEY || "";
    const llmKey = stored.llm.apiKey || globalKey;
    return {
      baseUrl: stored.llm.baseUrl,
      apiKey: llmKey,
      modelName: stored.llm.modelName
    };
  })();
}

function isMimoModel(modelName: string): boolean {
  return modelName.startsWith("mimo-");
}

function buildLlmPayload(
  modelName: string,
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
  options?: { temperature?: number; top_p?: number }
): MimoChatPayload {
  const payload: MimoChatPayload = {
    model: modelName,
    messages,
    ...options
  };
  if (isMimoModel(modelName)) {
    payload.thinking = { type: "disabled" };
  }
  return payload;
}

function buildLlmHeaders(apiKey: string): Record<string, string> {
  return {
    "api-key": apiKey,
    "Authorization": `Bearer ${apiKey}`,
    "Content-Type": "application/json"
  };
}

function normalizeApiSettings(value: unknown): ApiSettings {
  if (!value || typeof value !== "object") {
    return {};
  }

  const candidate = value as ApiSettings;
  const apiKey = typeof candidate.apiKey === "string" ? candidate.apiKey.trim() : "";
  const apiEndpoint = typeof candidate.apiEndpoint === "string" ? candidate.apiEndpoint.trim() : "";

  return {
    ...(apiKey ? { apiKey } : {}),
    ...(apiEndpoint ? { apiEndpoint } : {})
  };
}

async function updateWorkspace(workspaceId: string, update: (workspace: StoredWorkspace) => StoredWorkspace): Promise<StoredWorkspace> {
  const operation = workspaceWriteQueue.then(async () => {
    // 直接读取单个 workspace 文件，避免加载所有 workspace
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

async function renameWithRetry(from: string, to: string): Promise<void> {
  const retryableCodes = new Set(["EPERM", "EACCES", "EBUSY"]);
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
      if (!retryableCodes.has(code || "") || attempt === 7) {
        throw error;
      }
      await delay(40 * (attempt + 1));
    }
  }
}

async function updateAudiobookCharacter(
  workspaceId: string,
  characterId: string,
  update: (character: AudiobookCharacter, workspace: StoredAudiobookWorkspace) => void
): Promise<AudiobookCharacter> {
  const operation = workspaceWriteQueue.then(async () => {
    // 直接读取单个 workspace 文件，避免加载所有 workspace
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

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function startAudiobookGenerationJob(workspaceId: string, apiKey: string, apiEndpoint: string): void {
  if (activeAudiobookGenerationJobs.has(workspaceId)) {
    return;
  }

  activeAudiobookGenerationJobs.add(workspaceId);
  void generateAudiobookProductsInBatches(workspaceId, apiKey, apiEndpoint)
    .catch((error) => {
      console.error("[audiobook:generate] background generation failed", error);
    })
    .finally(() => {
      activeAudiobookGenerationJobs.delete(workspaceId);
    });
}

async function fetchTextWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<{ response: globalThis.Response; text: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const text = await response.text();
    return { response, text };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error(`生成超时（${Math.round(timeoutMs / 1000)}秒），已跳过`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function generateAudiobookProductsInBatches(workspaceId: string, apiKey: string, apiEndpoint: string): Promise<void> {
  const batchSize = 2; // 减少并发数量，降低内存压力

  while (true) {
    const batch = await updateAudiobookProducts(workspaceId, (workspace) => {
      const chapter = getActiveAudiobookChapter(workspace);
      const pending = chapter.products.filter((product) => product.status === "pending").slice(0, batchSize);
      const startedAt = new Date().toISOString();
      for (const product of pending) {
        product.status = "generating";
        product.error = undefined;
        product.createdAt = startedAt;
      }
      chapter.updatedAt = startedAt;
      syncAudiobookWorkspaceFromChapter(workspace, chapter);
      return pending.map((product) => ({ ...product }));
    });

    if (batch.length === 0) {
      return;
    }

    // 逐个处理产品，避免同时加载多个音频到内存
    for (const product of batch) {
      if (product.isSoundEffect) {
        await updateAudiobookProduct(workspaceId, product.id, (target) => {
          target.status = "ready";
          target.error = undefined;
        });
        continue;
      }
      // characterId 为空时，尝试按名称查找角色并回补 ID
      if (!product.characterId && product.characterName) {
        const resolved = await getAudiobookCharacterSnapshot(workspaceId, null, product.characterName);
        if (resolved) {
          await updateAudiobookProduct(workspaceId, product.id, (target) => {
            target.characterId = resolved.id;
          });
          product.characterId = resolved.id;
        }
      }

      const startMs = Date.now();
      try {
        const audioDataUrl = await synthesizeAudiobookProduct(workspaceId, product, apiKey, apiEndpoint);
        // 音频存为独立文件，避免 workspace JSON 膨胀导致 OOM
        const fileRef = await saveAudioToFile(workspaceId, product.id, audioDataUrl);
        await updateAudiobookProduct(workspaceId, product.id, (target) => {
          target.audioDataUrl = fileRef;
          target.status = "ready";
          target.error = undefined;
          target.elapsedMs = Date.now() - startMs;
        });
      } catch (error) {
        await updateAudiobookProduct(workspaceId, product.id, (target) => {
          target.status = "error";
          target.error = error instanceof Error ? error.message : "生成失败";
          target.elapsedMs = Date.now() - startMs;
        });
      }

      // 每个产品处理完后短暂延迟，让 GC 有机会回收内存
      await delay(100);
    }

    // 每批次处理完后更长延迟，让 GC 充分回收
    await delay(500);
  }
}

async function synthesizeAudiobookProduct(
  workspaceId: string,
  product: AudiobookProduct,
  apiKey: string,
  apiEndpoint: string
): Promise<string> {
  const character = await getAudiobookCharacterSnapshot(workspaceId, product.characterId, product.characterName);
  if (!character?.voiceDataUrl) {
    throw new Error(`${product.characterName || "当前角色"}缺少可复用音色，请先在音色库生成或上传参考音频。`);
  }

  // 将文件引用解析为 base64 data URL（voiceDataUrl 可能是 file:// 引用）
  const resolvedVoiceUrl = await resolveAudioDataUrl(character.voiceDataUrl);
  if (!resolvedVoiceUrl) {
    throw new Error(`${product.characterName || "当前角色"}的音色文件不存在，请重新生成音色。`);
  }

  const payload: MimoPayload = {
    model: "mimo-v2.5-tts-voiceclone",
    messages: [
      { role: "user", content: product.instruction },
      { role: "assistant", content: product.text }
    ],
    audio: {
      format: "wav",
      voice: resolvedVoiceUrl
    }
  };

  const { response: upstreamResponse, text: responseText } = await fetchTextWithTimeout(apiEndpoint, {
    method: "POST",
    headers: { "api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  }, audiobookProductTimeoutMs);
  if (!upstreamResponse.ok) {
    throw new Error(`voiceclone失败：HTTP ${upstreamResponse.status}`);
  }

  let parsed: unknown;
  try {
    parsed = parseJson(responseText);
    const audioData = extractAudioData(parsed);
    if (!audioData) {
      throw new Error("voiceclone响应中没有音频数据");
    }
    return `data:audio/wav;base64,${audioData}`;
  } finally {
    // 释放大对象引用
    parsed = null;
  }
}

async function getAudiobookCharacterSnapshot(workspaceId: string, characterId: string | null, characterName?: string): Promise<AudiobookCharacter | null> {
  // 直接读取单个 workspace 文件，避免加载所有 workspace
  const filePath = path.join(workspacesDir, `${workspaceId}.json`);
  try {
    const raw = await readFile(filePath, "utf-8");
    const workspace = normalizeStoredWorkspace(JSON.parse(raw));
    if (workspace.type !== "audiobook") {
      return null;
    }
    // 优先按 ID 匹配
    if (characterId) {
      const character = workspace.characters.find((item) => item.id === characterId);
      if (character) return { ...character };
    }
    // ID 匹配失败时，按名称或别名回退匹配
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

/**
 * 从 segment 同步最新的角色绑定信息到 product。
 * 用户可能在产品创建后修改了 segment 的角色分配，retry 时需要同步。
 */
async function syncProductCharacterFromSegment(
  workspaceId: string,
  product: AudiobookProduct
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
    // segment 有角色绑定时，使用 segment 的最新绑定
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

async function updateAudiobookProduct(
  workspaceId: string,
  productId: string,
  update: (product: AudiobookProduct, workspace: StoredAudiobookWorkspace) => void
): Promise<AudiobookProduct | null> {
  try {
    const product = await updateAudiobookProducts(workspaceId, (workspace) => {
      const chapter = getActiveAudiobookChapter(workspace);
      const target = chapter.products.find((item) => item.id === productId);
      if (!target) {
        return null;
      }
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

async function updateAudiobookProducts<T>(workspaceId: string, update: (workspace: StoredAudiobookWorkspace) => T): Promise<T> {
  const operation = workspaceWriteQueue.then(async () => {
    // 直接读取单个 workspace 文件，避免加载所有 workspace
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

function parseWorkspaceStore(raw: string): { activeWorkspaceId?: string | null; workspaces?: Record<string, unknown>[] } {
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

function normalizeWorkspaceStore(parsed: { activeWorkspaceId?: string | null; workspaces?: Record<string, unknown>[] }): WorkspaceStore {
  const workspaces = Array.isArray(parsed.workspaces) ? parsed.workspaces.map(normalizeStoredWorkspace) : [];
  return {
    activeWorkspaceId: parsed.activeWorkspaceId ?? workspaces[0]?.id ?? null,
    workspaces
  };
}

function normalizeWorkspaceName(value: unknown): string {
  const name = String(value || "").trim();
  return name || `未命名工作台 ${new Date().toLocaleString("zh-CN", { hour12: false })}`;
}

function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function createAudiobookNarrator(now = new Date().toISOString()): AudiobookCharacter {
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

function normalizeAudiobookCharacter(raw: Partial<AudiobookCharacter> & Record<string, unknown>): AudiobookCharacter {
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

function ensureNarratorCharacter(characters: AudiobookCharacter[]): AudiobookCharacter[] {
  const normalized = characters.map((item) => normalizeAudiobookCharacter(item));
  if (normalized.some((item) => item.roleType === "narrator" || item.name === "旁白")) {
    return normalized.map((item) => item.roleType === "narrator" || item.name === "旁白"
      ? { ...item, name: "旁白", roleType: "narrator", isSystem: true }
      : item);
  }
  return [createAudiobookNarrator(), ...normalized];
}

function normalizeAudiobookChapter(raw: Partial<AudiobookChapter> & Record<string, unknown>, fallbackTitle: string): AudiobookChapter {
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

function getActiveAudiobookChapter(workspace: StoredAudiobookWorkspace): AudiobookChapter {
  let chapter = workspace.chapters.find((item) => item.id === workspace.activeChapterId);
  if (!chapter) {
    chapter = workspace.chapters[0];
    workspace.activeChapterId = chapter.id;
  }
  syncAudiobookWorkspaceFromChapter(workspace, chapter);
  return chapter;
}

function syncAudiobookWorkspaceFromChapter(workspace: StoredAudiobookWorkspace, chapter = getActiveAudiobookChapterUnsafe(workspace)): void {
  if (!chapter) {
    return;
  }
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

function findAudiobookCharacterByNameOrAlias(workspace: StoredAudiobookWorkspace, name: string): AudiobookCharacter | undefined {
  const normalizedName = name.trim();
  if (!normalizedName) {
    return undefined;
  }
  return workspace.characters.find((character) =>
    character.name === normalizedName || character.aliases.some((alias) => alias === normalizedName)
  );
}

function normalizeStoredWorkspace(raw: Record<string, unknown>): StoredWorkspace {
  // 向后兼容：旧数据没有 type 字段，默认为 board
  const type = (raw.type as string) || "board";

  if (type === "novel") {
    const np = (raw.novelProject || raw) as Record<string, unknown>;
    const now = new Date().toISOString();
    const novelProject = {
      // 保留磁盘上所有字段（worldView, locations, factions 等客户端扩展字段）
      ...np,
      // 覆盖/确保类型安全的基本字段
      id: String(np.id || raw.id || createId("novel")),
      title: String(np.title || raw.name || "未命名小说"),
      type: "novel" as const,
      inspiration: String(np.inspiration || ""),
      intro: String(np.intro || ""),
      characters: Array.isArray(np.characters) ? np.characters as NovelCharacter[] : [],
      outline: String(np.outline || ""),
      chapters: Array.isArray(np.chapters) ? np.chapters as NovelChapter[] : [],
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
    for (const chapter of chapters) {
      for (const product of chapter.products) {
        if (product.status === "generating") {
          product.status = "error";
          product.error = "生成被中断，请重试";
        }
      }
    }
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
