import type { Express, NextFunction } from "express";
import multer from "multer";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { addWorkspaceToIndex, updateWorkspace, removeWorkspaceFromIndex, normalizeStoredWorkspace, workspacesDir, readSingleWorkspace, writeSingleWorkspaceAndUpdateIndex, ensureNarratorCharacter, syncAudiobookWorkspaceFromChapter, getActiveAudiobookChapter } from "../services/storage.js";
import { resolveWorkspaceAudioUrls, resolveCharacterAudioUrlsOnly, resolveAudioDataUrl, saveAudioToFile, AUDIO_FILE_PREFIX, resolveCharacterAudioUrls } from "../services/audio.js";
import { createId, normalizeWorkspaceName } from "../services/fs.js";
import { getLlmConfig, buildLlmHeaders, buildLlmPayload } from "../services/llm.js";
import { fetchWithProxy } from "../proxy.js";
import { getCustomPrompt } from "./prompts.js";
import { parseJson, extractMessageContent, resolveVoiceMimeType, maxAudioBytes } from "../util.js";
import type { StoredWorkspace, StoredAudiobookWorkspace, StoredBoardWorkspace, StoredVideobookWorkspace, WorkspaceIndex, SmartWorkspacePlan, SmartWorkspaceSegment, MimoChatPayload, AudiobookCharacter, VideobookScene, VideobookCharacter, VideobookEpisode, VideobookAudioSource } from "../types.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxAudioBytes, files: 1 }
});

// ====== Smart workspace helpers ======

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

// ====== Routes ======

export function registerWorkspacesRoutes(app: Express): void {
  app.get("/api/workspaces", async (_req, res, next) => {
    try {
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
      const filePath = path.join(workspacesDir, `${req.params.id}.json`);
      let workspace: StoredWorkspace;
      try {
        const raw = await readFile(filePath, "utf-8");
        workspace = normalizeStoredWorkspace(JSON.parse(raw));
      } catch (error) {
        const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
        if (code === "ENOENT") {
          res.status(404).json({ error: "Workspace not found." });
          return;
        }
        throw error;
      }

      const excludeAudio = req.query.excludeAudio === "true";
      if (!excludeAudio) {
        await resolveWorkspaceAudioUrls(workspace);
      } else if (workspace.type === "audiobook") {
        await resolveCharacterAudioUrlsOnly(workspace as StoredAudiobookWorkspace);
      }

      res.json(workspace);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/audiobook/:workspaceId/products/:productId/audio", async (req, res, next) => {
    try {
      const filePath = path.join(workspacesDir, `${req.params.workspaceId}.json`);
      let workspace: StoredWorkspace;
      try {
        const raw = await readFile(filePath, "utf-8");
        workspace = normalizeStoredWorkspace(JSON.parse(raw));
      } catch {
        res.status(404).json({ error: "工作区不存在。" });
        return;
      }

      if (workspace.type !== "audiobook") {
        res.status(400).json({ error: "不是有声书工作区。" });
        return;
      }

      const audiobook = workspace as StoredAudiobookWorkspace;
      let targetProduct;
      for (const chapter of audiobook.chapters) {
        targetProduct = chapter.products.find((p) => p.id === req.params.productId);
        if (targetProduct) break;
      }

      if (!targetProduct) {
        res.status(404).json({ error: "产品不存在。" });
        return;
      }

      if (!targetProduct.audioDataUrl) {
        res.status(404).json({ error: "音频尚未生成。" });
        return;
      }

      const audioDataUrl = await resolveAudioDataUrl(targetProduct.audioDataUrl);
      if (!audioDataUrl) {
        res.status(404).json({ error: "音频文件不存在。" });
        return;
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

  app.post("/api/workspaces/smart", upload.single("voice"), async (req, res, next) => {
    const startedAt = Date.now();

    try {
      const sceneDescription = String(req.body?.sceneDescription || "").trim();
      const script = String(req.body?.script || "").trim();
      const scriptSegments = splitScriptSegments(script);
      const hasReferenceAudio = Boolean(req.file);

      const voiceMime = req.file ? resolveVoiceMimeType(req.file) : null;
      if (req.file && !voiceMime) {
        res.status(400).json({
          error: "Unsupported audio type. Please upload an mp3, m4a/mp4 audio, or wav file.",
          receivedMimeType: req.file.mimetype,
          fileName: req.file.originalname
        });
        return;
      }

      if (!sceneDescription) {
        res.status(400).json({ error: "Scene description is required." });
        return;
      }

      if (scriptSegments.length === 0) {
        res.status(400).json({ error: "Script must include at least one paragraph. Use ---- to separate paragraphs." });
        return;
      }

      const llm = await getLlmConfig(req);
      if (!llm.apiKey) {
        res.status(500).json({
          error: "MIMO_API_KEY is not configured. Copy .env.example to .env and set your key."
        });
        return;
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

      const upstreamResponse = await fetchWithProxy(`${llm.baseUrl}/chat/completions`, {
        method: "POST",
        headers: buildLlmHeaders(llm.apiKey),
        body: JSON.stringify(payload)
      }, llm.proxyUrl);

      const responseText = await upstreamResponse.text();
      const elapsedMs = Date.now() - startedAt;
      const parsed = parseJson(responseText);

      if (!upstreamResponse.ok) {
        res.status(upstreamResponse.status).json({
          error: "MiMo smart workspace request failed.",
          status: upstreamResponse.status,
          elapsedMs,
          details: parsed ?? responseText
        });
        return;
      }

      const content = extractMessageContent(parsed);
      if (!content) {
        res.status(502).json({
          error: "MiMo response did not include choices[0].message.content.",
          elapsedMs,
          details: parsed
        });
        return;
      }

      const plan = parseSmartWorkspacePlan(content);
      if (!plan) {
        res.status(502).json({
          error: "MiMo response was not valid smart workspace JSON.",
          elapsedMs,
          details: content
        });
        return;
      }

      const segments = normalizeSmartWorkspaceSegments(plan, scriptSegments.length);
      if (!segments) {
        res.status(502).json({
          error: "MiMo smart workspace segment count did not match the script paragraphs.",
          expected: scriptSegments.length,
          details: plan
        });
        return;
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
            const patch = req.body.novelProject as Record<string, unknown>;
            // Defense: prevent overwriting non-empty data with empty arrays
            if (Array.isArray(patch.characters) && patch.characters.length === 0 && np.characters.length > 0) {
              delete patch.characters;
            }
            if (Array.isArray(patch.chapters) && patch.chapters.length === 0 && np.chapters.length > 0) {
              delete patch.chapters;
            }
            if (Array.isArray(patch.virtualChapters) && patch.virtualChapters.length === 0 && np.virtualChapters.length > 0) {
              delete patch.virtualChapters;
            }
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

        if (current.type === "videobook") {
          const c = current as unknown as StoredVideobookWorkspace;
          const hasBaseUpdatedAt = typeof req.body?.baseUpdatedAt === "string";
          const isStaleSave = hasBaseUpdatedAt && req.body.baseUpdatedAt !== c.updatedAt;
          if (isStaleSave) {
            // Stale save: client state is outdated, don't overwrite server-side changes
            return { ...c, updatedAt: now };
          }
          return {
            ...c,
            name: normalizeWorkspaceName(req.body?.name ?? c.name),
            updatedAt: now,
            scenes: Array.isArray(req.body?.scenes) ? req.body.scenes as VideobookScene[] : c.scenes,
            characters: Array.isArray(req.body?.characters) ? req.body.characters as VideobookCharacter[] : c.characters,
            episodes: Array.isArray(req.body?.episodes) ? req.body.episodes as VideobookEpisode[] : c.episodes,
            defaultAudioSource: req.body?.defaultAudioSource ?? c.defaultAudioSource,
            status: req.body?.status ?? c.status,
            episodeCount: req.body?.episodeCount ?? c.episodeCount,
            currentEpisode: req.body?.currentEpisode ?? c.currentEpisode,
            generationMode: req.body?.generationMode ?? c.generationMode,
          };
        }

        if (current.type === "board") {
          const b = current as unknown as StoredBoardWorkspace;
          return {
            ...b,
            name: normalizeWorkspaceName(req.body?.name ?? b.name),
            updatedAt: now,
            nodes: Array.isArray(req.body?.nodes) ? req.body.nodes : b.nodes,
            edges: Array.isArray(req.body?.edges) ? req.body.edges : b.edges,
            stashItems: Array.isArray(req.body?.stashItems) ? b.stashItems : b.stashItems,
            viewport: req.body?.viewport ?? b.viewport
          };
        }

        const fallback = current as unknown as StoredWorkspace;
        return {
          ...fallback,
          name: normalizeWorkspaceName(req.body?.name ?? fallback.name),
          updatedAt: now,
        };
      });
      res.json(updated);
    } catch (error) {
      next(error);
    }
  });

  app.delete("/api/workspaces/:id", async (req, res, next) => {
    try {
      const filePath = path.join(workspacesDir, `${req.params.id}.json`);
      try {
        await readFile(filePath, "utf-8");
      } catch (error) {
        const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
        if (code === "ENOENT") {
          res.status(404).json({ error: "Workspace not found." });
          return;
        }
        throw error;
      }

      await removeWorkspaceFromIndex(req.params.id);
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  });
}
