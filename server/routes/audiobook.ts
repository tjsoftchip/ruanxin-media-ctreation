import type { Express, NextFunction } from "express";
import multer from "multer";
import { createProviderFromRequest } from "../providers/index.js";
import type { TtsProvider } from "../providers/types.js";
import type { LlmSettings } from "../types.js";
import {
  addWorkspaceToIndex, readSingleWorkspace, writeSingleWorkspaceAndUpdateIndex,
  normalizeStoredWorkspace, normalizeAudiobookCharacter, normalizeAudiobookChapter,
  ensureNarratorCharacter, createAudiobookNarrator, getActiveAudiobookChapter,
  syncAudiobookWorkspaceFromChapter, getAudiobookCharacterSnapshot,
  updateAudiobookCharacter, updateAudiobookProducts, updateAudiobookProduct,
  syncProductCharacterFromSegment, findAudiobookCharacterByNameOrAlias,
  dataDir,
} from "../services/storage.js";
import {
  saveAudioToFile, resolveAudioDataUrl, resolveWorkspaceAudioUrls,
  resolveCharacterAudioUrls, resolveCharacterAudioUrlsOnly, AUDIO_FILE_PREFIX,
} from "../services/audio.js";
import { createId } from "../services/fs.js";
import { getLlmConfig, buildLlmHeaders, buildLlmPayload, isMimoModel } from "../services/llm.js";
import { getCustomPrompt } from "./prompts.js";
import { parseJson, extractMessageContent, extractAudioData, resolveVoiceMimeType, maxAudioBytes, type SegmentedLine } from "../util.js";
import type {
  StoredWorkspace, StoredAudiobookWorkspace,
  AudiobookCharacter, AudiobookSegment, AudiobookChapter, AudiobookProduct,
  MimoResponse, MimoPayload, MimoVoiceDesignPayload, MimoChatPayload,
  AudiobookSegmentationItem,
} from "../types.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxAudioBytes, files: 1 }
});

const audiobookProductTimeoutMs = 60000;
const activeAudiobookGenerationJobs = new Set<string>();

// ====== Helper functions ======

function parseNovelTextWithRegex(novelText: string): SegmentedLine[] {
  const lines = novelText.split("\n");
  const results: SegmentedLine[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const isSoundEffect = /^[（(]\s*【/.test(trimmed) && /[】].*[)）]\s*$/.test(trimmed);
    if (isSoundEffect) {
      results.push({ speaker: "音效", emotion: "", text: trimmed, isSoundEffect: true });
      continue;
    }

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
      // 退化到正则解析
    }
  }
  return parseNovelTextWithRegex(novelText);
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

function sanitizeVoiceSampleText(value: string): string {
  return value
    .replace(/^[\s"'""‘’「」『』（）()[\]【】]+|[\s"'""‘’「」『』（）()[\]【】]+$/g, "")
    .replace(/^(台词|试听台词|text)\s*[:：]\s*/i, "")
    .replace(/\s+/g, "")
    .slice(0, 80)
    .trim();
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

async function synthesizeAudiobookProduct(
  workspaceId: string,
  product: AudiobookProduct,
  provider: TtsProvider
): Promise<string> {
  const character = await getAudiobookCharacterSnapshot(workspaceId, product.characterId, product.characterName);
  if (!character?.voiceDataUrl) {
    throw new Error(`${product.characterName || "当前角色"}缺少可复用音色，请先在音色库生成或上传参考音频。`);
  }

  const resolvedVoiceUrl = await resolveAudioDataUrl(character.voiceDataUrl);
  if (!resolvedVoiceUrl) {
    throw new Error(`${product.characterName || "当前角色"}的音色文件不存在，请重新生成音色。`);
  }

  const result = await provider.voiceClone({
    text: product.text,
    referenceAudioDataUrl: resolvedVoiceUrl,
    instruction: product.instruction,
  });

  return result.audioDataUrl;
}

function startAudiobookGenerationJob(workspaceId: string, provider: TtsProvider): void {
  if (activeAudiobookGenerationJobs.has(workspaceId)) {
    return;
  }

  activeAudiobookGenerationJobs.add(workspaceId);
  void generateAudiobookProductsInBatches(workspaceId, provider)
    .catch((error) => {
      console.error("[audiobook:generate] background generation failed", error);
    })
    .finally(() => {
      activeAudiobookGenerationJobs.delete(workspaceId);
    });
}

async function generateAudiobookProductsInBatches(workspaceId: string, ttsProviderForAudiobook: TtsProvider): Promise<void> {
  const batchSize = 2;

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

    for (const product of batch) {
      if (product.isSoundEffect) {
        await updateAudiobookProduct(workspaceId, product.id, (target) => {
          target.status = "ready";
          target.error = undefined;
        });
        continue;
      }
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
        const audioDataUrl = await synthesizeAudiobookProduct(workspaceId, product, ttsProviderForAudiobook);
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

      await new Promise((r) => setTimeout(r, 100));
    }

    await new Promise((r) => setTimeout(r, 500));
  }
}

function formatBytes(bytes: number): string {
  const mb = bytes / 1024 / 1024;
  return `${mb.toFixed(1)} MB`;
}

// ====== Routes ======

export function registerAudiobookRoutes(app: Express): void {
  app.post("/api/audiobook", async (req, res, next) => {
    try {
      const now = new Date().toISOString();
      const novelText = String(req.body?.novelText || "").trim();
      const characterHints = String(req.body?.characterHints || "").trim();

      if (!novelText) {
        res.status(400).json({ error: "小说原文不能为空。" });
        return;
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
          res.status(404).json({ error: "有声书工作区不存在。" });
          return;
        }
        throw error;
      }
      if (workspace.type !== "audiobook") {
        res.status(404).json({ error: "有声书工作区不存在。" });
        return;
      }

      const novelText = String(req.body?.novelText || "").trim();
      const characterHints = String(req.body?.characterHints || "").trim();
      if (!novelText) {
        res.status(400).json({ error: "小说原文不能为空。" });
        return;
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
          res.status(404).json({ error: "有声书工作区不存在。" });
          return;
        }
        throw error;
      }
      if (workspace.type !== "audiobook") {
        res.status(404).json({ error: "有声书工作区不存在。" });
        return;
      }

      const chapter = workspace.chapters.find((item) => item.id === req.params.chapterId);
      if (!chapter) {
        res.status(404).json({ error: "章节不存在。" });
        return;
      }

      const nextNovelText = typeof req.body?.novelText === "string" ? req.body.novelText.trim() : chapter.novelText;
      const shouldResegment = nextNovelText !== chapter.novelText;
      if (shouldResegment && !nextNovelText) {
        res.status(400).json({ error: "小说原文不能为空。" });
        return;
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
          res.status(404).json({ error: "有声书工作区不存在。" });
          return;
        }
        throw error;
      }
      if (workspace.type !== "audiobook") {
        res.status(404).json({ error: "有声书工作区不存在。" });
        return;
      }

      if (workspace.chapters.length <= 1) {
        res.status(400).json({ error: "至少需要保留一个章节。" });
        return;
      }

      const chapterIndex = workspace.chapters.findIndex((item) => item.id === req.params.chapterId);
      if (chapterIndex === -1) {
        res.status(404).json({ error: "章节不存在。" });
        return;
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
          res.status(404).json({ error: "有声书工作区不存在。" });
          return;
        }
        throw error;
      }
      if (workspace.type !== "audiobook") {
        res.status(404).json({ error: "有声书工作区不存在。" });
        return;
      }
      const chapter = workspace.chapters.find((item) => item.id === req.params.chapterId);
      if (!chapter) {
        res.status(404).json({ error: "章节不存在。" });
        return;
      }
      syncAudiobookWorkspaceFromChapter(workspace, chapter);
      workspace.updatedAt = new Date().toISOString();
      await writeSingleWorkspaceAndUpdateIndex(workspace);
      res.json({ workspace, chapter });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/audiobook/:id/characters", upload.single("voice"), async (req, res, next) => {
    try {
      const workspaceId = String(req.params.id);
      let workspace: StoredWorkspace;
      try {
        workspace = await readSingleWorkspace(workspaceId);
      } catch (error) {
        const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
        if (code === "ENOENT") {
          res.status(404).json({ error: "有声书工作区不存在。" });
          return;
        }
        throw error;
      }
      if (workspace.type !== "audiobook") {
        res.status(404).json({ error: "有声书工作区不存在。" });
        return;
      }

      const name = String(req.body?.name || "").trim();
      if (!name) {
        res.status(400).json({ error: "角色名称不能为空。" });
        return;
      }

      const voiceMime = req.file ? resolveVoiceMimeType(req.file) : null;
      if (req.file && !voiceMime) {
        res.status(400).json({ error: "仅支持 mp3、m4a/mp4 或 wav 参考音频。" });
        return;
      }

      let referenceAudioDataUrl: string | undefined;
      if (req.file && voiceMime) {
        const rawDataUrl = `data:${voiceMime};base64,${req.file.buffer.toString("base64")}`;
        const tempId = `ref-${Date.now().toString(36)}`;
        referenceAudioDataUrl = await saveAudioToFile(workspaceId, tempId, rawDataUrl);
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
        res.json({ character: existingNarrator, characters: workspace.characters });
        return;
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

  app.put("/api/audiobook/:id/characters/:charId", upload.single("voice"), async (req, res, next) => {
    try {
      const voiceMime = req.file ? resolveVoiceMimeType(req.file) : null;
      if (req.file && !voiceMime) {
        res.status(400).json({ error: "仅支持 mp3、m4a/mp4 或 wav 参考音频。" });
        return;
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
          res.status(404).json({ error: "有声书工作区不存在。" });
          return;
        }
        throw error;
      }
      if (workspace.type !== "audiobook") {
        res.status(404).json({ error: "有声书工作区不存在。" });
        return;
      }

      const llm = await getLlmConfig(req);
      if (!llm.apiKey) {
        res.status(500).json({ error: "MIMO_API_KEY is not configured." });
        return;
      }
      const chapter = getActiveAudiobookChapter(workspace);

      const customPrompt = await getCustomPrompt("audiobook-character-analysis");

      if (customPrompt) {
        const userMessage = customPrompt
          .replace(/\{characterHints\}/g, chapter.characterHints || "（无）")
          .replace(/\{novelText\}/g, chapter.novelText);
        const systemPrompt = "只输出严格JSON，不要Markdown，不要解释。JSON结构：{\"characters\":[{\"name\":\"string\",\"personality\":\"string\",\"voiceDescription\":\"string\"}]}";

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
          res.status(502).json({ error: `无法连接LLM服务 (${llm.baseUrl})，请检查LLM服务是否已启动。`, details: detail });
          return;
        }

        const responseText = await upstreamResponse.text();
        if (!upstreamResponse.ok) {
          res.status(upstreamResponse.status).json({ error: "LLM调用失败", details: responseText });
          return;
        }

        const parsed = parseJson(responseText) as MimoResponse;
        const content = parsed?.choices?.[0]?.message?.content;
        if (!content) {
          res.status(502).json({ error: "LLM返回内容为空", raw: responseText });
          return;
        }

        let charactersData: { name: string; personality: string; voiceDescription: string }[];
        try {
          const cleaned = content.replace(/```json?\s*/g, "").replace(/```\s*/g, "").trim();
          const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
          charactersData = jsonMatch ? JSON.parse(jsonMatch[0]).characters : JSON.parse(cleaned).characters;
        } catch {
          res.status(502).json({ error: "无法解析LLM返回的JSON", raw: content });
          return;
        }

        if (!Array.isArray(charactersData)) {
          res.status(502).json({ error: "LLM返回格式错误：缺少characters数组", raw: content });
          return;
        }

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
        return;
      }

      // Default non-custom prompt path
      const systemPrompt = `你是一位专业的有声书制作导演和角色分析师。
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
      const userMessage = `用户提供的关键人物背景信息：
${chapter.characterHints || "（无）"}

小说原文：
${chapter.novelText}

请分析出场人物并生成音色描述。`;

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
        res.status(502).json({ error: `无法连接LLM服务 (${llm.baseUrl})，请检查LLM服务是否已启动。`, details: detail });
        return;
      }

      const responseText = await upstreamResponse.text();
      if (!upstreamResponse.ok) {
        res.status(upstreamResponse.status).json({ error: "LLM调用失败", details: responseText });
        return;
      }

      const parsed = parseJson(responseText) as MimoResponse;
      const content = parsed?.choices?.[0]?.message?.content;
      if (!content) {
        res.status(502).json({ error: "LLM返回内容为空", raw: responseText });
        return;
      }

      let charactersData: { name: string; personality: string; voiceDescription: string }[];
      try {
        const cleaned = content.replace(/```json?\s*/g, "").replace(/```\s*/g, "").trim();
        const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
        charactersData = jsonMatch ? JSON.parse(jsonMatch[0]).characters : JSON.parse(cleaned).characters;
      } catch {
        res.status(502).json({ error: "无法解析LLM返回的JSON", raw: content });
        return;
      }

      if (!Array.isArray(charactersData)) {
        res.status(502).json({ error: "LLM返回格式错误：缺少characters数组", raw: content });
        return;
      }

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
          res.status(404).json({ error: "有声书工作区不存在。" });
          return;
        }
        throw error;
      }
      if (workspace.type !== "audiobook") {
        res.status(404).json({ error: "有声书工作区不存在。" });
        return;
      }

      const character = workspace.characters.find((c) => c.id === req.params.charId);
      if (!character) {
        res.status(404).json({ error: "角色不存在。" });
        return;
      }

      // Note: This uses the context from the outer scope via createProviderFromRequest and getApiConfig
      // Since these are in index.ts, we need to handle it here
      const llm = await getLlmConfig(req);

      if (character.voiceMode === "cloned" && character.referenceAudioDataUrl) {
        const updatedCharacter = await updateAudiobookCharacter(req.params.id, req.params.charId, (target) => {
          target.voiceDataUrl = character.referenceAudioDataUrl || target.voiceDataUrl;
          target.voiceStatus = "ready";
          target.voiceError = undefined;
          target.isVoiceLocked = true;
        });
        await resolveCharacterAudioUrls(updatedCharacter);
        res.json({ character: updatedCharacter });
        return;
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
        res.status(502).json({ error: updatedCharacter.voiceError });
        return;
      }

      if (optimizedVoiceDescription && optimizedVoiceDescription !== character.voiceDescription) {
        character.voiceDescription = optimizedVoiceDescription;
        await updateAudiobookCharacter(req.params.id, req.params.charId, (target) => {
          target.voiceDescription = optimizedVoiceDescription;
        });
      }

      const testText = await generateAudiobookCharacterVoiceSampleText(workspace, character, llm);

      let provider: TtsProvider;
      const headers = req.headers as Record<string, string | string[] | undefined>;
      try {
        provider = await createProviderFromRequest(dataDir, headers);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : "TTS 提供商配置错误";
        const updatedCharacter = await updateAudiobookCharacter(req.params.id, req.params.charId, (target) => {
          target.voiceStatus = "error";
          target.voiceError = errorMessage;
        });
        res.status(500).json({ error: updatedCharacter.voiceError });
        return;
      }

      let voiceResult;
      try {
        voiceResult = await provider.voiceDesign({
          text: testText,
          voiceDescription: optimizedVoiceDescription || character.voiceDescription,
        });
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : "音色生成失败";
        const updatedCharacter = await updateAudiobookCharacter(req.params.id, req.params.charId, (target) => {
          target.voiceStatus = "error";
          target.voiceError = errorMessage;
        });
        res.status(502).json({ error: updatedCharacter.voiceError });
        return;
      }

      const voiceFileRef = await saveAudioToFile(req.params.id, `voice-${req.params.charId}`, voiceResult.audioDataUrl);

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
          res.status(404).json({ error: "有声书工作区不存在。" });
          return;
        }
        throw error;
      }
      if (workspace.type !== "audiobook") {
        res.status(404).json({ error: "有声书工作区不存在。" });
        return;
      }

      const character = workspace.characters.find((c) => c.id === req.params.charId);
      if (!character) {
        res.status(404).json({ error: "角色不存在。" });
        return;
      }

      if (character.isSystem) {
        res.status(400).json({ error: "系统角色（旁白）不可删除。" });
        return;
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
          res.status(404).json({ error: "有声书工作区不存在。" });
          return;
        }
        throw error;
      }
      if (workspace.type !== "audiobook") {
        res.status(404).json({ error: "有声书工作区不存在。" });
        return;
      }

      const character = workspace.characters.find((c) => c.id === req.params.charId);
      if (!character) {
        res.status(404).json({ error: "角色不存在。" });
        return;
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
          res.status(404).json({ error: "有声书工作区不存在。" });
          return;
        }
        throw error;
      }
      if (workspace.type !== "audiobook") {
        res.status(404).json({ error: "有声书工作区不存在。" });
        return;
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
          res.status(404).json({ error: "有声书工作区不存在。" });
          return;
        }
        throw error;
      }
      if (workspace.type !== "audiobook") {
        res.status(404).json({ error: "有声书工作区不存在。" });
        return;
      }

      const chapter = getActiveAudiobookChapter(workspace);
      const segment = chapter.segments.find((s) => s.id === req.params.segId);
      if (!segment) {
        res.status(404).json({ error: "段落不存在。" });
        return;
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
          res.status(404).json({ error: "有声书工作区不存在。" });
          return;
        }
        throw error;
      }
      if (workspace.type !== "audiobook") {
        res.status(404).json({ error: "有声书工作区不存在。" });
        return;
      }

      let ttsProvider: TtsProvider;
      const headers = req.headers as Record<string, string | string[] | undefined>;
      try {
        ttsProvider = await createProviderFromRequest(dataDir, headers);
      } catch (error) {
        res.status(500).json({
          error: error instanceof Error ? error.message : "TTS 提供商配置错误"
        });
        return;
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

        startAudiobookGenerationJob(req.params.id, ttsProvider);
        res.status(202).json({ products, running: true });
        return;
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

      startAudiobookGenerationJob(req.params.id, ttsProvider);
      res.status(202).json({ products, running: true });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/audiobook/:id/products/:productId/retry", async (req, res, next) => {
    try {
      let ttsProvider: TtsProvider;
      const headers = req.headers as Record<string, string | string[] | undefined>;
      try {
        ttsProvider = await createProviderFromRequest(dataDir, headers);
      } catch (error) {
        res.status(500).json({
          error: error instanceof Error ? error.message : "TTS 提供商配置错误"
        });
        return;
      }

      let product = await updateAudiobookProduct(req.params.id, req.params.productId, (target) => {
        target.status = "generating";
        target.audioDataUrl = null;
        target.error = undefined;
        target.elapsedMs = undefined;
        target.createdAt = new Date().toISOString();
      });

      if (!product) {
        res.status(404).json({ error: "产物不存在或已被替换。" });
        return;
      }

      const synced = await syncProductCharacterFromSegment(req.params.id, product);
      if (synced.characterId !== product.characterId || synced.characterName !== product.characterName) {
        await updateAudiobookProduct(req.params.id, product.id, (target) => {
          target.characterId = synced.characterId;
          target.characterName = synced.characterName;
        });
        product = { ...product, characterId: synced.characterId, characterName: synced.characterName };
        console.log(`[retry] synced character: ${product.characterId} (${product.characterName})`);
      }

      if (!product.characterId && product.characterName) {
        const resolved = await getAudiobookCharacterSnapshot(req.params.id, null, product.characterName);
        if (resolved) {
          await updateAudiobookProduct(req.params.id, product.id, (target) => {
            target.characterId = resolved.id;
          });
          product = { ...product, characterId: resolved.id };
        }
      }

      const character = await getAudiobookCharacterSnapshot(req.params.id, product.characterId, product.characterName);
      console.log(`[retry] product=${product.id}, characterId=${product.characterId}, characterName=${product.characterName}, characterFound=${!!character}, hasVoiceData=${!!character?.voiceDataUrl}, voiceStatus=${character?.voiceStatus}`);

      const startMs = Date.now();
      try {
        const audioDataUrl = await synthesizeAudiobookProduct(req.params.id, product, ttsProvider);
        const fileRef = await saveAudioToFile(req.params.id, product.id, audioDataUrl);
        const updatedProduct = await updateAudiobookProduct(req.params.id, product.id, (target) => {
          target.audioDataUrl = fileRef;
          target.status = "ready";
          target.error = undefined;
          target.elapsedMs = Date.now() - startMs;
        });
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
}
