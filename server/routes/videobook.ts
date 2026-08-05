import type { Express, NextFunction } from "express";
import path from "node:path";
import { addWorkspaceToIndex, readSingleWorkspace, workspacesDir, dataDir, writeSingleWorkspaceAndUpdateIndex, normalizeStoredWorkspace, readStoredSettings } from "../services/storage.js";
import { createId } from "../services/fs.js";
import { resolveWorkspaceAudioUrls } from "../services/audio.js";
import type { VideobookScene, VideobookCharacter, VideobookEpisode, VideobookAudioSource, StoredVideobookWorkspace, NovelProject, StoredWorkspace, NovelCharacter, VideobookUtterance, VideobookUtteranceKind } from "../types.js";
import { getComfyUIBackend } from "../comfyui/comfyui-backend.js";
import { ComfyUIClient } from "../comfyui/client.js";
import { getWorkflow, listWorkflows, DEFAULT_WORKFLOW_ID } from "../comfyui/workflows.js";
import { createImageBackend, createVideoBackend } from "../comfyui/backend-factory.js";
import { createTask, listTasks, updateTask, getNextPendingTaskSync } from "../services/task-queue.js";
import type { Task, TaskType } from "../services/task-queue.js";
import { composePage, writePagesToPdf } from "../services/comic.js";
import { mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const serverPort = parseInt(process.env.PORT || "3001", 10);

function createSceneId(): string {
  return `scene-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

async function backendForWs(ws: StoredVideobookWorkspace) {
  const settings = await readStoredSettings();
  if (ws.comfyuiUrl) {
    settings.comfyui = { url: ws.comfyuiUrl };
  }
  return {
    image: createImageBackend(settings, ws.comfyuiUrl, ws.workflowId || DEFAULT_WORKFLOW_ID),
    video: createVideoBackend(settings, ws.comfyuiUrl, ws.workflowId || DEFAULT_WORKFLOW_ID),
  };
}

function nowISO(): string {
  return new Date().toISOString();
}

function isImageReferenceUsable(imageUrl: string | undefined): boolean {
  if (!imageUrl) return false;
  // Only accept actual image sources: data URIs, HTTP URLs, or absolute file paths
  if (imageUrl.startsWith("data:")) return true;
  if (imageUrl.startsWith("http://") || imageUrl.startsWith("https://")) return true;
  if (imageUrl.startsWith("/")) return true;
  // Reject text prompts, "prompt:..." strings, and relative paths
  return false;
}
function collectReferenceImages(scene: VideobookScene, ws: StoredVideobookWorkspace): { imagePath: string; label: string }[] {
  const refs: { imagePath: string; label: string }[] = [];
  const seenChars = new Set<string>();

  // From characterEntries (may include costume info)
  for (const entry of scene.characterEntries || []) {
    const char = ws.characters.find((c) => c.id === entry.characterId);
    if (!char) continue;
    seenChars.add(char.id);
    if (char.imageUrl && isImageReferenceUsable(char.imageUrl)) {
      refs.push({ imagePath: char.imageUrl, label: `${char.name}` });
    }
    if (entry.costumeId) {
      const costume = char.costumes?.find((c) => c.id === entry.costumeId);
      if (costume?.referenceImage && isImageReferenceUsable(costume.referenceImage)) {
        refs.push({ imagePath: costume.referenceImage, label: `${char.name} (${costume.name})` });
      }
    }
  }

  // Fallback: from characterIds (auto-created scenes may only set characterIds)
  for (const cid of scene.characterIds || []) {
    if (seenChars.has(cid)) continue;
    const char = ws.characters.find((c) => c.id === cid);
    if (!char) continue;
    if (char.imageUrl && isImageReferenceUsable(char.imageUrl)) {
      refs.push({ imagePath: char.imageUrl, label: `${char.name}` });
    }
  }
  const seen = new Set<string>();
  return refs.filter((r) => {
    if (seen.has(r.imagePath)) return false;
    seen.add(r.imagePath);
    return true;
  });
}

function markSceneStale(scene: VideobookScene): void {
  if (scene.imageUrl) { scene.imageUrl = null; scene.imageStatus = "pending"; scene.imageSource = null; scene.imageError = undefined; }
  if (scene.firstFrameUrl) { scene.firstFrameUrl = undefined; }
  if (scene.lastFrameUrl) { scene.lastFrameUrl = undefined; }
  if (scene.videoUrl) { scene.videoUrl = null; scene.videoStatus = "pending"; scene.videoError = undefined; }
  if (scene.audioUrl) { scene.audioUrl = null; scene.audioStatus = scene.audioSource === "tts" ? "pending" : "skipped"; scene.audioDuration = undefined; scene.audioError = undefined; }
  if (scene.imagePrompt) { scene.imagePrompt = undefined; }
  if (scene.videoPrompt) { scene.videoPrompt = undefined; }
  scene.isStale = true;
}

function clearStaleAssets(ws: StoredVideobookWorkspace): void {
  for (const scene of ws.scenes) {
    if (scene.isStale) {
      markSceneStale(scene);
      scene.isStale = false;
    }
  }
}

async function readVideobookOr404(id: string): Promise<StoredVideobookWorkspace> {
  const ws = await readSingleWorkspace(id);
  if (ws.type !== "videobook") throw Object.assign(new Error("Videobook workspace not found."), { status: 404 });
  return ws as StoredVideobookWorkspace;
}

export function registerVideobookRoutes(app: Express): void {
  // ====== CRUD ======

  app.post("/api/videobook", async (req, res, next) => {
    try {
      const now = nowISO();
      const name = String(req.body?.name || "").trim() || `新漫剧 ${new Date().toLocaleString("zh-CN", { hour12: false })}`;
      const defaultAudioSrc: VideobookAudioSource = req.body?.defaultAudioSource === "video-embedded" || req.body?.defaultAudioSource === "none"
        ? req.body.defaultAudioSource : "tts";
      const settings = await readStoredSettings();
      const workspace: StoredVideobookWorkspace = {
        id: createId("videobook"),
        type: "videobook",
        name,
        sourceType: null,
        sourceWorkspaceId: null,
        scenes: [],
        characters: [],
        defaultAudioSource: defaultAudioSrc,
        comfyuiUrl: settings.comfyui?.url || "http://127.0.0.1:8188",
        workflowId: DEFAULT_WORKFLOW_ID,
        enableSfx: false,
        status: "scenes",
        createdAt: now,
        updatedAt: now,
      };
      await addWorkspaceToIndex(workspace);
      res.status(201).json(workspace);
    } catch (error) { next(error); }
  });

  app.get("/api/videobook/:id", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      res.json(ws);
    } catch (error) { next(error); }
  });

  app.put("/api/videobook/:id", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const updated: StoredVideobookWorkspace = {
        ...ws,
        name: String(req.body?.name ?? ws.name),
        characters: Array.isArray(req.body?.characters) ? req.body.characters : ws.characters,
        defaultAudioSource: req.body?.defaultAudioSource ?? ws.defaultAudioSource,
        comfyuiUrl: String(req.body?.comfyuiUrl ?? ws.comfyuiUrl),
        workflowId: String(req.body?.workflowId ?? ws.workflowId ?? DEFAULT_WORKFLOW_ID),
        enableSfx: req.body?.enableSfx === true,
        status: req.body?.status ?? ws.status,
        episodes: Array.isArray(req.body?.episodes) ? req.body.episodes : ws.episodes,
        episodeCount: req.body?.episodeCount ?? ws.episodeCount,
        currentEpisode: req.body?.currentEpisode ?? ws.currentEpisode,
        generationMode: req.body?.generationMode ?? ws.generationMode,
        updatedAt: nowISO(),
      };
      await writeSingleWorkspaceAndUpdateIndex(updated);
      res.json(updated);
    } catch (error) { next(error); }
  });

  app.delete("/api/videobook/:id", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const { removeWorkspaceFromIndex } = await import("../services/storage.js");
      await removeWorkspaceFromIndex(ws.id);
      res.json({ ok: true });
    } catch (error) { next(error); }
  });

  // ====== Import ======

  app.post("/api/videobook/:id/import-text", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const text = String(req.body?.text || "").trim();
      if (!text) { res.status(400).json({ error: "文本内容不能为空。" }); return; }

      const paragraphs = text.split("\n").filter((l) => l.trim());
      const sceneAudioSrc = ws.defaultAudioSource || "tts";
      const scenes: VideobookScene[] = paragraphs.map((p, i) => ({
        id: createSceneId(),
        order: i,
        title: `场景 ${i + 1}`,
        scenePrompt: p.trim(),
        characterIds: [],
        imageStatus: "pending",
        imageUrl: null,
        imageSource: null,
        videoStatus: "pending",
        videoUrl: null,
        audioSource: sceneAudioSrc,
        audioStatus: sceneAudioSrc === "tts" ? "pending" : "skipped",
        audioUrl: null,
      }));

      ws.scenes = scenes;
      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.json(ws);
    } catch (error) { next(error); }
  });

  app.post("/api/videobook/:id/import-novel", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const novelId = String(req.body?.novelId || "");
      if (!novelId) { res.status(400).json({ error: "novelId 不能为空。" }); return; }

      const novelWs = await readSingleWorkspace(novelId);
      if (novelWs.type !== "novel") { res.status(400).json({ error: "源工作区不是小说类型。" }); return; }
      const np = novelWs.novelProject;

      ws.sourceType = "novel";
      ws.sourceWorkspaceId = novelId;

      const chars: VideobookCharacter[] = np.characters.map((c: NovelCharacter) => ({
        id: c.id,
        name: c.name,
        imageUrl: undefined,
        // referenceImage 存的是 "prompt:xxx" 格式，映射到 imagePrompt（去掉前缀）
        imagePrompt: c.referenceImage?.startsWith("prompt:") ? c.referenceImage.slice(7) : undefined,
        description: c.appearance || c.personality,
        visualHint: c.distinctiveFeatures || undefined,
        voiceSource: c.voiceConfig?.mode === "clone" ? "clone" : c.voiceConfig?.mode === "design" ? "design" : undefined,
        voiceDescription: c.voiceConfig?.voiceDescription || undefined,
        referenceAudioUrl: c.voiceConfig?.referenceAudio || undefined,
        costumes: (c.costumes ?? []).map((co) => ({
          id: co.id,
          name: co.name,
          description: co.description,
          // referenceImage 存的是 "prompt:xxx" 格式，去掉前缀存为纯提示词
          referenceImage: co.referenceImage?.startsWith("prompt:") ? co.referenceImage.slice(7) : co.referenceImage || undefined,
          imageStatus: co.imageStatus,
        })),
      }));
      ws.characters = chars;

      let sceneIndex = 0;
      const scenes: VideobookScene[] = [];
      const episodes: VideobookEpisode[] = [];
      const sceneAudioSrc = ws.defaultAudioSource || "tts";

      for (const ch of np.chapters) {
        const episodeId = `ep-${ch.id}`;
        const episodeSceneIds: string[] = [];
        const chapterText = ch.content;
        const paragraphs = chapterText.split("\n").filter((l) => l.trim());
        for (const p of paragraphs) {
          const sceneId = createSceneId();
          episodeSceneIds.push(sceneId);

          // 只分配场景文本中实际提到的角色
          const mentionedChars = chars.filter((c) => p.includes(c.name));
          const charEntries = mentionedChars.map((c) => ({ characterId: c.id }));

          scenes.push({
            id: sceneId,
            order: sceneIndex++,
            episodeId,
            title: `${ch.title} - 场景 ${scenes.length + 1}`,
            scenePrompt: p.trim(),
            novelText: p.trim(),
            characterIds: charEntries.map((e) => e.characterId),
            characterEntries: charEntries,
            imageStatus: "pending",
            imageUrl: null,
            imageSource: null,
            videoStatus: "pending",
            videoUrl: null,
            audioSource: sceneAudioSrc,
            audioStatus: sceneAudioSrc === "tts" ? "pending" : "skipped",
            audioUrl: null,
          });
        }
        episodes.push({
          id: episodeId,
          title: ch.title,
          sequence: episodes.length,
          sceneIds: episodeSceneIds,
          sourceChapterId: ch.id,
          status: "draft",
        });
      }

      ws.scenes = scenes;
      ws.episodes = episodes;
      ws.episodeCount = episodes.length;
      ws.currentEpisode = 0;
      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.json(ws);
    } catch (error) { next(error); }
  });

  // ====== 场景管理 ======

  app.post("/api/videobook/:id/scenes", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const sceneAudioSrc: VideobookAudioSource = req.body?.audioSource || ws.defaultAudioSource || "tts";
      const scene: VideobookScene = {
        id: createSceneId(),
        order: ws.scenes.length,
        episodeId: req.body?.episodeId || undefined,
        title: String(req.body?.title || `场景 ${ws.scenes.length + 1}`),
        scenePrompt: String(req.body?.scenePrompt || ""),
        novelText: req.body?.novelText || undefined,
        cameraDirection: req.body?.cameraDirection,
        characterIds: Array.isArray(req.body?.characterIds) ? req.body.characterIds : [],
        characterEntries: Array.isArray(req.body?.characterEntries) ? req.body.characterEntries : undefined,
        imageStatus: "pending",
        imageUrl: null,
        imageSource: null,
        videoStatus: "pending",
        videoUrl: null,
        audioSource: sceneAudioSrc,
        audioStatus: sceneAudioSrc === "tts" ? "pending" : "skipped",
        audioUrl: null,
      };
      ws.scenes.push(scene);
      if (scene.episodeId) {
        const ep = ws.episodes?.find((e) => e.id === scene.episodeId);
        if (ep) ep.sceneIds.push(scene.id);
      }
      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.status(201).json(scene);
    } catch (error) { next(error); }
  });

  app.get("/api/videobook/:id/scenes/:sceneId", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const scene = ws.scenes.find((s) => s.id === req.params.sceneId);
      if (!scene) { res.status(404).json({ error: "场景不存在。" }); return; }
      res.json(scene);
    } catch (error) { next(error); }
  });

  app.put("/api/videobook/:id/scenes/:sceneId", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const idx = ws.scenes.findIndex((s) => s.id === req.params.sceneId);
      if (idx < 0) { res.status(404).json({ error: "场景不存在。" }); return; }
      const prev = ws.scenes[idx];
      const updated = { ...prev, ...req.body, id: prev.id };
      if (req.body?.audioSource && req.body.audioSource !== updated.audioStatus) {
        updated.audioStatus = req.body.audioSource === "tts" ? "pending" : "skipped";
      }
      if (req.body?.scenePrompt !== undefined && req.body.scenePrompt !== prev.scenePrompt) {
        updated.isStale = true;
        markSceneStale(updated);
      }
      if (req.body?.characterEntries !== undefined) {
        updated.isStale = true;
        markSceneStale(updated);
      }
      if (req.body?.costumeId !== undefined) {
        updated.isStale = true;
        markSceneStale(updated);
      }
      ws.scenes[idx] = updated;
      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.json(ws.scenes[idx]);
    } catch (error) { next(error); }
  });

  app.delete("/api/videobook/:id/scenes/:sceneId", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      ws.scenes = ws.scenes.filter((s) => s.id !== req.params.sceneId);
      ws.scenes.forEach((s, i) => { s.order = i; });
      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.json({ ok: true });
    } catch (error) { next(error); }
  });

  app.post("/api/videobook/:id/scenes/split", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const text = String(req.body?.text || "").trim();
      if (!text) { res.status(400).json({ error: "文本内容不能为空。" }); return; }
      const sceneAudioSrc: VideobookAudioSource = ws.defaultAudioSource || "tts";
      const paragraphs = text.split("\n").filter((l) => l.trim());
      const newScenes: VideobookScene[] = paragraphs.map((p, i) => ({
        id: createSceneId(),
        order: ws.scenes.length + i,
        episodeId: req.body?.episodeId || undefined,
        title: `场景 ${ws.scenes.length + i + 1}`,
        scenePrompt: p.trim(),
        characterIds: Array.isArray(req.body?.characterIds) ? req.body.characterIds : [],
        characterEntries: Array.isArray(req.body?.characterEntries) ? req.body.characterEntries : undefined,
        imageStatus: "pending",
        imageUrl: null,
        imageSource: null,
        videoStatus: "pending",
        videoUrl: null,
        audioSource: sceneAudioSrc,
        audioStatus: sceneAudioSrc === "tts" ? "pending" : "skipped",
        audioUrl: null,
      }));
      ws.scenes.push(...newScenes);
      if (req.body?.episodeId) {
        const ep = ws.episodes?.find((e) => e.id === req.body.episodeId);
        if (ep) ep.sceneIds.push(...newScenes.map((s) => s.id));
      }
      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.status(201).json(newScenes);
    } catch (error) { next(error); }
  });

  // ====== 图片 ======

  app.post("/api/videobook/:id/scenes/:sceneId/image", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const idx = ws.scenes.findIndex((s) => s.id === req.params.sceneId);
      if (idx < 0) { res.status(404).json({ error: "场景不存在。" }); return; }

      ws.scenes[idx].imageStatus = "generating";
      ws.scenes[idx].imageError = undefined;
      await writeSingleWorkspaceAndUpdateIndex(ws);

      try {
        const { image: backend } = await backendForWs(ws);
        const prompt = req.body?.prompt || ws.scenes[idx].imagePrompt || ws.scenes[idx].scenePrompt;
        const outputDir = path.join(workspacesDir, "..", "videobook", ws.id, "images");
        const refs = collectReferenceImages(ws.scenes[idx], ws);
        const result = await backend.generateImage({
          prompt,
          outputDir,
          outputName: ws.scenes[idx].id,
          checkpoint: String(req.body?.checkpoint || getWorkflow(ws.workflowId).imageCheckpoint || process.env.COMFYUI_IMAGE_CHECKPOINT || "laowang_ARCH_MIX_V0.3.safetensors"),
          referenceImages: refs.length > 0 ? refs : undefined,
        });

        ws.scenes[idx].imageUrl = result.imagePath;
        ws.scenes[idx].imageStatus = "ready";
        ws.scenes[idx].imageSource = "comfyui-t2i";
        ws.scenes[idx].imageError = undefined;
        ws.scenes[idx].imagePrompt = prompt;
      } catch (err: unknown) {
        ws.scenes[idx].imageStatus = "error";
        ws.scenes[idx].imageError = err instanceof Error ? err.message : String(err);
      }

      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.json(ws.scenes[idx]);
    } catch (error) { next(error); }
  });

  app.put("/api/videobook/:id/scenes/:sceneId/image", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const idx = ws.scenes.findIndex((s) => s.id === req.params.sceneId);
      if (idx < 0) { res.status(404).json({ error: "场景不存在。" }); return; }

      ws.scenes[idx].imageUrl = req.body?.imageUrl ?? ws.scenes[idx].imageUrl;
      ws.scenes[idx].imageStatus = "ready";
      ws.scenes[idx].imageSource = "external";
      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.json(ws.scenes[idx]);
    } catch (error) { next(error); }
  });

  app.post("/api/videobook/:id/scenes/batch-images", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const generateLastFrame = req.body?.generateLastFrame !== false;
      const sceneIds: string[] = Array.isArray(req.body?.sceneIds)
        ? req.body.sceneIds
        : ws.scenes.filter((s) => s.imageStatus !== "ready").map((s) => s.id);

      for (const sceneId of sceneIds) {
        const idx = ws.scenes.findIndex((s) => s.id === sceneId);
        if (idx >= 0) {
          ws.scenes[idx].imageStatus = "generating";
          ws.scenes[idx].imageError = undefined;
        }
      }
      await writeSingleWorkspaceAndUpdateIndex(ws);

      const { image: backend } = await backendForWs(ws);
      const outputDir = path.join(workspacesDir, "..", "videobook", ws.id, "images");
      let previousSceneLastFrame: string | null = null;

      for (const sceneId of sceneIds) {
        const idx = ws.scenes.findIndex((s) => s.id === sceneId);
        if (idx < 0) continue;
        const scene = ws.scenes[idx];
        try {
          const prompt = scene.imagePrompt || scene.scenePrompt;
          const refs = collectReferenceImages(scene, ws);

           // Inject previous scene's last frame as continuity reference
           if (previousSceneLastFrame && isImageReferenceUsable(previousSceneLastFrame)) {
             refs.push({ imagePath: previousSceneLastFrame, label: "previous_scene_last_frame" });
           }

          const result = await backend.generateImage({
            prompt,
            outputDir,
            outputName: sceneId,
            checkpoint: String(req.body?.checkpoint || getWorkflow(ws.workflowId).imageCheckpoint || process.env.COMFYUI_IMAGE_CHECKPOINT || "laowang_ARCH_MIX_V0.3.safetensors"),
            referenceImages: refs.length > 0 ? refs : undefined,
          });
          scene.imageUrl = result.imagePath;
          scene.imageStatus = "ready";
          scene.imageSource = "comfyui-t2i";
          scene.imageError = undefined;

          if (generateLastFrame) {
            // Generate tail frame with a "last frame" modifier in the prompt
            const tailPrompt = `${prompt}, final moment of the scene, looking toward next scene, transitional composition, sense of continuation`;
            const tailResult = await backend.generateImage({
              prompt: tailPrompt,
              outputDir,
              outputName: `${sceneId}_tail`,
              referenceImages: refs.length > 0 ? refs : undefined,
            });
            scene.lastFrameUrl = tailResult.imagePath;
            previousSceneLastFrame = tailResult.imagePath;
          }
        } catch (err: unknown) {
          scene.imageStatus = "error";
          scene.imageError = err instanceof Error ? err.message : String(err);
        }
      }

      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.json(ws);
    } catch (error) { next(error); }
  });

  // ====== 漫画排版 ======

  app.put("/api/videobook/:id/scenes/:sceneId/panel", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const idx = ws.scenes.findIndex((s) => s.id === req.params.sceneId);
      if (idx < 0) { res.status(404).json({ error: "场景不存在。" }); return; }

      ws.scenes[idx].panelLayout = {
        pageLayout: req.body?.pageLayout || "single",
        gridPosition: req.body?.gridPosition,
        caption: req.body?.caption,
      };
      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.json(ws.scenes[idx]);
    } catch (error) { next(error); }
  });

  // ====== 视频 ======

  app.post("/api/videobook/:id/scenes/:sceneId/video", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const idx = ws.scenes.findIndex((s) => s.id === req.params.sceneId);
      if (idx < 0) { res.status(404).json({ error: "场景不存在。" }); return; }
      if (!ws.scenes[idx].imageUrl) { res.status(400).json({ error: "请先生成或上传图片。" }); return; }

      ws.scenes[idx].videoStatus = "generating";
      await writeSingleWorkspaceAndUpdateIndex(ws);

      try {
        const { video: backend } = await backendForWs(ws);
        const prompt = req.body?.prompt || ws.scenes[idx].videoPrompt || ws.scenes[idx].scenePrompt;
        const outputDir = path.join(workspacesDir, "..", "videobook", ws.id, "videos");
        const wf = getWorkflow(ws.workflowId);
        const videoCheckpoint = String(req.body?.checkpoint || wf.videoCheckpoint || process.env.COMFYUI_VIDEO_CHECKPOINT || "sulphur_dev_fp8mixed.safetensors");
        const result = await backend.generateVideo({
          prompt,
          imagePath: ws.scenes[idx].imageUrl!,
          outputDir,
          outputName: ws.scenes[idx].id,
          checkpoint: videoCheckpoint,
          lastFrameImagePath: ws.scenes[idx].lastFrameUrl || undefined,
          targetDuration: ws.scenes[idx].audioDuration || undefined,
        });

        ws.scenes[idx].videoUrl = result.videoPath;
        ws.scenes[idx].videoStatus = "ready";
      } catch (err: unknown) {
        ws.scenes[idx].videoStatus = "error";
        ws.scenes[idx].videoError = err instanceof Error ? err.message : String(err);
      }

      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.json(ws.scenes[idx]);
    } catch (error) { next(error); }
  });

  app.post("/api/videobook/:id/scenes/batch-videos", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const sceneIds: string[] = Array.isArray(req.body?.sceneIds)
        ? req.body.sceneIds
        : ws.scenes.filter((s) => s.imageUrl && s.videoStatus !== "ready").map((s) => s.id);
      const wf = getWorkflow(ws.workflowId);
      const defaultCheckpoint = String(req.body?.checkpoint || wf.videoCheckpoint || process.env.COMFYUI_VIDEO_CHECKPOINT || "sulphur_dev_fp8mixed.safetensors");

      for (const sceneId of sceneIds) {
        const idx = ws.scenes.findIndex((s) => s.id === sceneId);
        if (idx >= 0) ws.scenes[idx].videoStatus = "generating";
      }
      await writeSingleWorkspaceAndUpdateIndex(ws);

      const { video: backend } = await backendForWs(ws);
      const outputDir = path.join(workspacesDir, "..", "videobook", ws.id, "videos");

      for (const sceneId of sceneIds) {
        const idx = ws.scenes.findIndex((s) => s.id === sceneId);
        if (idx < 0 || !ws.scenes[idx].imageUrl) continue;
        try {
          const prompt = ws.scenes[idx].videoPrompt || ws.scenes[idx].scenePrompt;
          const result = await backend.generateVideo({
            prompt,
            imagePath: ws.scenes[idx].imageUrl!,
            outputDir,
            outputName: sceneId,
            checkpoint: defaultCheckpoint,
            lastFrameImagePath: ws.scenes[idx].lastFrameUrl || undefined,
            targetDuration: ws.scenes[idx].audioDuration || undefined,
          });
          ws.scenes[idx].videoUrl = result.videoPath;
          ws.scenes[idx].videoStatus = "ready";
        } catch (err: unknown) {
          ws.scenes[idx].videoStatus = "error";
          ws.scenes[idx].videoError = err instanceof Error ? err.message : String(err);
        }
      }

      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.json(ws);
    } catch (error) { next(error); }
  });

  // ====== Phase 6.1: 脏数据 ======

  app.put("/api/videobook/:id/characters/:characterId", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const idx = ws.characters.findIndex((c) => c.id === req.params.characterId);
      if (idx < 0) { res.status(404).json({ error: "角色不存在。" }); return; }
      const prev = ws.characters[idx];
      const updated = { ...prev, ...req.body, id: prev.id };

      if (req.body?.description !== undefined && req.body.description !== prev.description) {
        updated.imageUrl = undefined;
        if (updated.costumes) {
          for (const co of updated.costumes) { co.referenceImage = undefined; co.imageStatus = "pending"; }
        }
        for (const scene of ws.scenes) {
          if (scene.characterEntries?.some((e) => e.characterId === prev.id)) {
            markSceneStale(scene);
          }
        }
      }

      ws.characters[idx] = updated;
      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.json(ws.characters[idx]);
    } catch (error) { next(error); }
  });

  app.put("/api/videobook/:id/characters/:characterId/costumes/:costumeId", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const cIdx = ws.characters.findIndex((c) => c.id === req.params.characterId);
      if (cIdx < 0) { res.status(404).json({ error: "角色不存在。" }); return; }
      const char = ws.characters[cIdx];
      const coIdx = (char.costumes ?? []).findIndex((c) => c.id === req.params.costumeId);
      if (coIdx < 0) { res.status(404).json({ error: "服饰不存在。" }); return; }

      const prevDesc = char.costumes![coIdx].description;
      if (req.body?.description !== undefined && req.body.description !== prevDesc) {
        char.costumes![coIdx] = { ...char.costumes![coIdx], ...req.body, referenceImage: undefined, imageStatus: "pending" };
        for (const scene of ws.scenes) {
          if (scene.characterEntries?.some((e) => e.characterId === char.id && e.costumeId === req.params.costumeId)) {
            markSceneStale(scene);
          }
        }
      } else {
        char.costumes![coIdx] = { ...char.costumes![coIdx], ...req.body };
      }

      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.json(char.costumes![coIdx]);
    } catch (error) { next(error); }
  });

  app.post("/api/videobook/:id/clear-stale", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const staleScenes = ws.scenes.filter((s) => s.isStale);
      for (const scene of ws.scenes) {
        if (scene.isStale) {
          scene.isStale = false;
        }
      }
      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.json({ cleared: staleScenes.length });
    } catch (error) { next(error); }
  });

  // ====== 音频 ======

  app.post("/api/videobook/:id/scenes/:sceneId/audio", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const idx = ws.scenes.findIndex((s) => s.id === req.params.sceneId);
      if (idx < 0) { res.status(404).json({ error: "场景不存在。" }); return; }

      const scene = ws.scenes[idx];
      const wf = getWorkflow(ws.workflowId);
      const audioSrc = scene.audioSource || ws.defaultAudioSource || "tts";

      if (audioSrc !== "tts") {
        scene.audioStatus = "skipped";
        scene.audioUrl = null;
        scene.audioDuration = undefined;
        ws.updatedAt = nowISO();
        await writeSingleWorkspaceAndUpdateIndex(ws);
        res.json({ scene, success: 0, total: 0, totalDuration: 0 });
        return;
      }

      const speechUtts = (scene.utterances || []).filter(
        (u) => (u.kind === "dialogue" || u.kind === "voiceover") && u.text && u.text.trim()
      );

      // 无台词时保留旧逻辑作为兜底
      if (speechUtts.length === 0) {
        const ttsText = scene.novelText || scene.scenePrompt;
        if (!ttsText) {
          scene.audioStatus = "skipped";
          ws.updatedAt = nowISO();
          await writeSingleWorkspaceAndUpdateIndex(ws);
          res.json({ scene, success: 0, total: 0, totalDuration: 0 });
          return;
        }
        scene.audioStatus = "generating";
        await writeSingleWorkspaceAndUpdateIndex(ws);
        let duration: number | undefined;
        try {
          const outputDir = path.join(workspacesDir, "..", "videobook", ws.id, "audio");
          const outputPath = path.join(outputDir, `${scene.id}.wav`);
          const { synthesizeTts, getAudioDuration } = await import("../services/tts.js");
          await synthesizeTts({ text: ttsText, outputPath, dataDir });
          duration = await getAudioDuration(outputPath);
          scene.audioUrl = outputPath;
          scene.audioDuration = duration;
          scene.audioStatus = "ready";
        } catch (err) {
          scene.audioStatus = "error";
          scene.audioError = err instanceof Error ? err.message : String(err);
        }
        ws.updatedAt = nowISO();
        await writeSingleWorkspaceAndUpdateIndex(ws);
        res.json({ scene, success: duration ? 1 : 0, total: 1, totalDuration: duration || 0 });
        return;
      }

      // 逐条生成 utterance 音频
      scene.audioStatus = "generating";
      scene.audioUrl = null;
      scene.audioError = undefined;
      await writeSingleWorkspaceAndUpdateIndex(ws);

      const outputDir = path.join(workspacesDir, "..", "videobook", ws.id, "audio");
      const { synthesizeTts, getAudioDuration } = await import("../services/tts.js");
      let totalDuration = 0;
      let successCount = 0;

      for (const utt of speechUtts) {
        utt.audioStatus = "generating";
        const char = utt.characterId ? ws.characters.find((c) => c.id === utt.characterId) : undefined;
        const outputPath = path.join(outputDir, `${scene.id}_${utt.id}.wav`);
        try {
          await synthesizeTts({
            text: utt.text!,
            outputPath,
            dataDir,
            instruction: utt.emotion || undefined,
            voice: char?.voiceDescription || char?.referenceAudioUrl
              ? {
                  voiceDescription: char?.voiceDescription,
                  referenceAudioUrl: char?.referenceAudioUrl,
                }
              : undefined,
          });
          const duration = await getAudioDuration(outputPath);
          utt.audioUrl = outputPath;
          utt.audioDuration = duration;
          utt.audioStatus = "ready";
          totalDuration += duration;
          successCount++;
        } catch (err) {
          utt.audioStatus = "error";
          utt.audioError = err instanceof Error ? err.message : String(err);
        }
      }

      const sfxUtts = (scene.utterances || []).filter(
        (u) => u.kind === "sfx" && u.description && u.description.trim()
      );

      if (sfxUtts.length > 0 && !wf.capabilities.hasNativeSfx) {
        if (ws.enableSfx) {
          const { synthesizeSfx } = await import("../services/tts.js");
          for (const utt of sfxUtts) {
            utt.audioStatus = "generating";
            const outputPath = path.join(outputDir, `${scene.id}_${utt.id}_sfx.wav`);
            try {
              await synthesizeSfx({
                description: utt.description!.trim(),
                seconds: 3,
                outputPath,
                dataDir,
              });
              const duration = await getAudioDuration(outputPath);
              utt.audioUrl = outputPath;
              utt.audioDuration = duration;
              utt.audioStatus = "ready";
            } catch (err) {
              utt.audioStatus = "error";
              utt.audioError = err instanceof Error ? err.message : String(err);
            }
          }
        } else {
          for (const utt of sfxUtts) {
            utt.audioStatus = "skipped";
            utt.audioUrl = undefined;
            utt.audioDuration = undefined;
          }
        }
      }

      scene.audioDuration = totalDuration;
      scene.audioStatus = successCount > 0 ? "ready" : "error";
      if (successCount < speechUtts.length) {
        scene.audioError = `${speechUtts.length - successCount} 条台词生成失败`;
      }
      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.json({ scene, success: successCount, total: speechUtts.length, totalDuration });
    } catch (error) { next(error); }
  });

  app.put("/api/videobook/:id/scenes/:sceneId/audio", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const idx = ws.scenes.findIndex((s) => s.id === req.params.sceneId);
      if (idx < 0) { res.status(404).json({ error: "场景不存在。" }); return; }

      ws.scenes[idx].audioUrl = req.body?.audioUrl ?? ws.scenes[idx].audioUrl;
      ws.scenes[idx].audioStatus = "ready";
      ws.scenes[idx].audioDuration = req.body?.audioDuration;
      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.json(ws.scenes[idx]);
    } catch (error) { next(error); }
  });

  // ====== 合成 / Render ======

  app.post("/api/videobook/:id/compose-pages", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const outputDir = path.join(workspacesDir, "..", "videobook", ws.id, "comic-pages");
      const scenesWithImages = ws.scenes.filter((s) => s.imageUrl);

      const LAYOUT_SIZES: Record<string, number> = { single: 1, "split-2": 2, "grid-4": 4, "grid-6": 6 };
      const pagePaths: string[] = [];
      let i = 0;
      let pageNum = 1;
      while (i < scenesWithImages.length) {
        const layout = scenesWithImages[i].panelLayout?.pageLayout || "grid-4";
        const scenesPerPage = LAYOUT_SIZES[layout] || 4;
        const batch = scenesWithImages.slice(i, i + scenesPerPage);
        const panels = batch.map((s) => ({
          sceneId: s.id,
          imagePath: s.imageUrl!,
          caption: s.panelLayout?.caption || s.title,
          gridPosition: s.panelLayout?.gridPosition || { row: 0, col: 0, rowSpan: 1, colSpan: 1 },
        }));
        const pagePath = await composePage(panels, layout as never, outputDir, pageNum);
        pagePaths.push(pagePath);
        i += scenesPerPage;
        pageNum++;
      }

      res.json({ pageCount: pagePaths.length, pages: pagePaths });
    } catch (error) { next(error); }
  });

  // 逐条 utterance 音频混流到场景视频：
  // - BGM 取自视频自带音轨（ComfyUI Sulphur 模型嵌入），volume=0.35 降低响度
  // - 台词/旁白按数组顺序依次播放（adelay 累计偏移），volume=1.4
  // - 音效按累计偏移播放，volume=1.0（不触发 ducking）
  // - 台词/旁白播放期间对 BGM 做 sidechain ducking
  async function probeMediaDuration(mediaPath: string, fallbackSeconds: number): Promise<number> {
    try {
      const { stdout } = await execFileAsync("ffprobe", [
        "-v", "error",
        "-show_entries", "format=duration",
        "-of", "csv=p=0",
        mediaPath,
      ]);
      const seconds = parseFloat(stdout.trim());
      return isNaN(seconds) || seconds <= 0 ? fallbackSeconds : seconds;
    } catch {
      return fallbackSeconds;
    }
  }

  async function probeAudioDuration(audioPath: string): Promise<number> {
    return probeMediaDuration(audioPath, 3);
  }

  async function videoHasAudioStream(videoPath: string): Promise<boolean> {
    try {
      const { stdout } = await execFileAsync("ffprobe", [
        "-v", "error",
        "-select_streams", "a",
        "-show_entries", "stream=codec_type",
        "-of", "csv=p=0",
        videoPath,
      ]);
      return stdout.trim().includes("audio");
    } catch {
      return true;
    }
  }

  async function mixUtterancesWithVideo(params: {
    videoPath: string;
    utterances: VideobookUtterance[];
    outputPath: string;
  }): Promise<void> {
    const { videoPath, utterances, outputPath } = params;

    const used = utterances.filter(
      (u): u is VideobookUtterance & { audioUrl: string } => !!u.audioUrl && !!u.audioUrl.trim()
    );

    const offsetsMs: number[] = [];
    let cumulativeMs = 0;
    for (const utt of used) {
      offsetsMs.push(cumulativeMs);
      cumulativeMs += (await probeAudioDuration(utt.audioUrl)) * 1000;
    }
    const totalUtteranceSeconds = cumulativeMs / 1000;

    const hasVideoAudio = await videoHasAudioStream(videoPath);
    const videoDuration = await probeMediaDuration(videoPath, Math.max(30, totalUtteranceSeconds));
    const audioTarget = Math.max(videoDuration, totalUtteranceSeconds);

    const inputs: string[] = [];
    let videoInputIdx = 0;
    if (hasVideoAudio) {
      inputs.push("-i", videoPath);
    } else {
      inputs.push(
        "-f", "lavfi",
        "-t", String(audioTarget),
        "-i", "anullsrc=channel_layout=stereo:sample_rate=48000",
      );
    }

    const filters: string[] = [];
    const speechLabels: string[] = [];
    const sfxLabels: string[] = [];

    used.forEach((utt, idx) => {
      const inIdx = idx + 1;
      inputs.push("-i", utt.audioUrl);
      const delayMs = Math.max(0, Math.round(offsetsMs[idx]));
      const isSpeech = utt.kind === "dialogue" || utt.kind === "voiceover";
      const volume = isSpeech ? 1.4 : 1.0;
      const label = `utt${inIdx}`;
      filters.push(
        `[${inIdx}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${delayMs}|${delayMs},volume=${volume}[${label}]`
      );
      if (isSpeech) {
        speechLabels.push(label);
      } else {
        sfxLabels.push(label);
      }
    });

    if (!hasVideoAudio) {
      videoInputIdx = 1 + used.length;
      inputs.push("-i", videoPath);
    }

    filters.push("[0:a]aresample=48000,aformat=channel_layouts=stereo,volume=0.35[bgm]");

    const finalInputs: string[] = [];
    if (speechLabels.length > 0) {
      const speechLabel = speechLabels.length === 1 ? speechLabels[0] : "speech";
      if (speechLabels.length > 1) {
        filters.push(`[${speechLabels.join("][")}]amix=inputs=${speechLabels.length}:normalize=0[speech]`);
      }
      filters.push(`[${speechLabel}]asplit=2[side][main]`);
      filters.push(`[bgm][side]sidechaincompress=threshold=0.05:ratio=20:attack=20:release=400[bgmduck]`);
      filters.push(`[bgmduck]apad=whole_dur=${audioTarget.toFixed(3)}[bgmpad]`);
      finalInputs.push("[bgmpad]", "[main]");
    } else {
      finalInputs.push("[bgm]");
    }
    for (const label of sfxLabels) finalInputs.push(`[${label}]`);

    filters.push(`[${finalInputs.join("][")}]amix=inputs=${finalInputs.length}:duration=first:normalize=0[a]`);

    const ffArgs = [
      ...inputs,
      "-filter_complex",
      filters.join(";"),
      "-map", `${videoInputIdx}:v`,
      "-map", "[a]",
      "-c:v", "copy",
      "-c:a", "aac",
      "-b:a", "192k",
      "-y", outputPath,
    ];
    await execFileAsync("ffmpeg", ffArgs);
  }

  app.post("/api/videobook/:id/render", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const format = String(req.query.format || "video");
      const episodeId = req.body?.episodeId as string | undefined;
      const outputDir = path.join(workspacesDir, "..", "videobook", ws.id, "output");
      await mkdir(outputDir, { recursive: true });

      const scenes = episodeId
        ? ws.scenes.filter((s) => s.episodeId === episodeId || (ws.episodes?.find((e) => e.id === episodeId)?.sceneIds ?? []).includes(s.id))
        : ws.scenes;

      if (format === "capcut") {
        const capcutDir = path.join(outputDir, "capcut_draft");
        await mkdir(capcutDir, { recursive: true });
        const videoSegments: Array<{ id: string; path: string; duration: number; title: string }> = [];
        for (const scene of scenes) {
          const scPath = scene.videoUrl || scene.imageUrl;
          if (!scPath) continue;
          const duration = scene.audioDuration || scene.videoDuration || 5;
          const dest = path.join(capcutDir, `${scene.id}${path.extname(scPath)}`);
          try { await execFileAsync("cp", [scPath, dest]); } catch { continue; }
          videoSegments.push({ id: scene.id, path: `${scene.id}${path.extname(scPath)}`, duration, title: scene.title });
        }
        const draftContent = {
          version: "2.0.0",
          id: ws.id,
          name: ws.name,
          materials: {
            videos: videoSegments.map((s) => ({ id: s.id, path: s.path, duration: s.duration })),
          },
          timelines: [
            {
              type: "video",
              segments: videoSegments.map((s, i) => ({
                id: s.id,
                materialId: s.id,
                start: videoSegments.slice(0, i).reduce((sum, x) => sum + x.duration, 0),
                duration: s.duration,
                speed: 1,
              })),
            },
            {
              type: "audio",
              segments: videoSegments
                .filter((s) => ws.scenes.find((sc) => sc.id === s.id)?.audioUrl)
                .map((s, i) => ({
                  id: `audio_${s.id}`,
                  materialId: s.id,
                  start: videoSegments.slice(0, i).reduce((sum, x) => sum + x.duration, 0),
                  duration: s.duration,
                  volume: 1,
                })),
            },
          ],
        };
        await writeFile(path.join(capcutDir, "draft_content.json"), JSON.stringify(draftContent, null, 2));
        res.json({ format: "capcut", outputPath: capcutDir, scenesCount: videoSegments.length });
        return;
      }

      if (format === "comic") {
        const scenesWithImages = scenes.filter((s) => s.imageUrl);
        const LAYOUT_SIZES: Record<string, number> = { single: 1, "split-2": 2, "grid-4": 4, "grid-6": 6 };
        const pagePaths: string[] = [];
        let i = 0;
        let pageNum = 1;
        while (i < scenesWithImages.length) {
          const layout = scenesWithImages[i].panelLayout?.pageLayout || "grid-4";
          const scenesPerPage = LAYOUT_SIZES[layout] || 4;
          const batch = scenesWithImages.slice(i, i + scenesPerPage);
          const panels = batch.map((s) => ({
            sceneId: s.id,
            imagePath: s.imageUrl!,
            caption: s.panelLayout?.caption || s.title,
            gridPosition: s.panelLayout?.gridPosition || { row: 0, col: 0, rowSpan: 1, colSpan: 1 },
          }));
          const pagePath = await composePage(panels, layout as never, path.join(workspacesDir, "..", "videobook", ws.id, "comic-pages"), pageNum);
          pagePaths.push(pagePath);
          i += scenesPerPage;
          pageNum++;
        }
        const outputName = episodeId ? `episode_${episodeId}` : ws.name;
        const pdfPath = path.join(outputDir, `${outputName}.pdf`);
        await writePagesToPdf(pagePaths, pdfPath);
        res.json({ format: "comic", outputPath: pdfPath, pageCount: pagePaths.length, episodeId: episodeId || null });
        return;
      }

      if (format === "video" || format === "audiobook-comic") {
        if (!existsSync("ffmpeg") && !existsSync("/usr/bin/ffmpeg") && !existsSync("/usr/local/bin/ffmpeg") && !existsSync("/usr/bin/ffmpeg")) {
          res.status(400).json({ error: "FFmpeg 未安装，无法合成视频。" });
          return;
        }

        const sceneClips: string[] = [];
        for (const scene of scenes) {
          if (format === "video" && scene.videoUrl) {
            const utteranceAudios = (scene.utterances || []).filter((u) => u.audioUrl && u.audioUrl.trim());
            if (utteranceAudios.length > 0) {
              const mixedPath = path.join(outputDir, `scene_${scene.id}_mixed.mp4`);
              try {
                await mixUtterancesWithVideo({
                  videoPath: scene.videoUrl,
                  utterances: utteranceAudios,
                  outputPath: mixedPath,
                });
                sceneClips.push(mixedPath);
              } catch (err) {
                console.warn("mixUtterancesWithVideo 失败，使用原始视频:", err);
                sceneClips.push(scene.videoUrl);
              }
            } else {
              const hasTtsAudio = scene.audioUrl && (scene.audioSource || ws.defaultAudioSource || "tts") === "tts";
              if (hasTtsAudio) {
                const mixedPath = path.join(outputDir, `mixed_${scene.id}.mp4`);
                const ffArgs = [
                  "-i", scene.videoUrl,
                  "-i", scene.audioUrl!,
                  "-filter_complex",
                  "[0:a]volume=0.4[bgm];[1:a]volume=1.5[voice];[bgm][voice]amix=inputs=2:duration=first[a]",
                  "-map", "0:v",
                  "-map", "[a]",
                  "-c:v", "copy",
                  "-y", mixedPath,
                ];
                try {
                  await execFileAsync("ffmpeg", ffArgs);
                  sceneClips.push(mixedPath);
                } catch {
                  sceneClips.push(scene.videoUrl);
                }
              } else {
                sceneClips.push(scene.videoUrl);
              }
            }
          } else if (scene.imageUrl) {
            const imageClip = path.join(outputDir, `clip_${scene.id}.mp4`);
            const audioSrc = scene.audioSource || ws.defaultAudioSource || "tts";
            const hasAudio = scene.audioUrl && audioSrc === "tts";
            const ffArgs = [
              "-loop", "1", "-i", scene.imageUrl,
              ...(hasAudio ? ["-i", scene.audioUrl!] : []),
              "-c:v", "libx264",
              "-t", hasAudio && scene.audioDuration ? String(scene.audioDuration) : "5",
              "-pix_fmt", "yuv420p", "-y", imageClip,
            ];
            await execFileAsync("ffmpeg", ffArgs);
            sceneClips.push(imageClip);
          }
        }

        if (!sceneClips.length) { res.status(400).json({ error: "没有可合成的场景。" }); return; }

        const listPath = path.join(outputDir, "concat_list.txt");
        const listContent = sceneClips.map((c) => `file '${c}'`).join("\n");
        await writeFile(listPath, listContent);

        const outputName = episodeId ? `episode_${episodeId}` : ws.name;
        const outputPath = path.join(outputDir, `${outputName}.mp4`);
        await execFileAsync("ffmpeg", [
          "-f", "concat", "-safe", "0", "-i", listPath,
          "-c", "copy", "-y", outputPath,
        ]);

        if (req.body?.zipAll && ws.episodes && ws.episodes.length > 1) {
          const outputZip = path.join(outputDir, `${ws.name}.zip`);
          const zipArgs = ["-j", outputZip];
          for (const ep of ws.episodes) {
            const epPath = path.join(outputDir, `episode_${ep.id}.mp4`);
            if (existsSync(epPath)) zipArgs.push(epPath);
          }
          if (zipArgs.length > 2) {
            await execFileAsync("zip", zipArgs);
            await writeFile(outputPath, Buffer.from(""));
            res.json({ format: "zip", outputPath: outputZip, episodeCount: zipArgs.length - 2, episodes: ws.episodes.map((e) => e.id) });
            return;
          }
        }

        res.json({ format, outputPath, sceneCount: sceneClips.length, episodeId: episodeId || null });
        return;
      }

      res.status(400).json({ error: `不支持的格式: ${format}。可选: video, comic, audiobook-comic, capcut` });
    } catch (error) { next(error); }
  });

  // ====== LLM 分镜端点 ======

  async function callLLM(systemPrompt: string, userMessage: string): Promise<string> {
    const { getLlmConfig, buildLlmPayload, buildLlmHeaders } = await import("../services/llm.js");
    const { fetchWithProxy } = await import("../proxy.js");
    const llm = await getLlmConfig({ headers: {} });
    if (!llm.apiKey) throw new Error("LLM 未配置，请先在设置中配置 API Key。");
    const payload = buildLlmPayload(llm.modelName, [
      { role: "system", content: systemPrompt },
      { role: "user", content: userMessage },
    ]);
    const res = await fetchWithProxy(`${llm.baseUrl}/chat/completions`, {
      method: "POST",
      headers: buildLlmHeaders(llm.apiKey),
      body: JSON.stringify(payload),
    }, llm.proxyUrl);
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`LLM 调用失败 (${res.status}): ${text.slice(0, 200)}`);
    }
    const data = await res.json();
    return data.choices?.[0]?.message?.content || "";
  }

  app.post("/api/videobook/:id/scenes/ai-split", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const novelText = String(req.body?.text || ws.scenes.map((s) => s.scenePrompt).join("\n")).trim();
      if (!novelText) { res.status(400).json({ error: "文本内容不能为空。" }); return; }

      const characterList = ws.characters.map((c) => `${c.name}${c.description ? ` (${c.description})` : ""}`).join("、");
      const prompt = `你是一位专业的漫剧导演。请根据小说内容，将其拆分为一系列适合制作漫剧的场景。

每个场景需要包含：
- title：场景标题（10字以内）
- scenePrompt：场景描述（30-80字），描述画面内容、角色位置、镜头运动
- cameraDirection：镜头方向（如"中景""近景""全景""从右至左"）

要求：
1. 按叙事节奏拆分，每个场景应包含完整的情节节拍
2. 场景描述要可视化，适合AI生图
3. 识别并列出所有出场角色

只输出严格JSON，不要Markdown，不要解释。
JSON结构：{"scenes":[{"title":"string","scenePrompt":"string","cameraDirection":"string","characterIds":["string"]}]}

小说内容：
${novelText}
角色列表：
${characterList}`;

      const response = await callLLM("你是一个专业的漫剧导演，擅长将小说文本拆分为场景。", prompt);
      const parsed = JSON.parse(response.replace(/```json|```/g, "").trim());
      const sceneAudioSrc = ws.defaultAudioSource || "tts";
      const newScenes: VideobookScene[] = (parsed.scenes || []).map((s: Record<string, unknown>, i: number) => ({
        id: createSceneId(),
        order: ws.scenes.length + i,
        title: String(s.title || `场景 ${ws.scenes.length + i + 1}`),
        scenePrompt: String(s.scenePrompt || ""),
        cameraDirection: String(s.cameraDirection || ""),
        characterIds: Array.isArray(s.characterIds) ? s.characterIds as string[] : [],
        imageStatus: "pending", imageUrl: null, imageSource: null,
        videoStatus: "pending", videoUrl: null,
        audioSource: sceneAudioSrc,
        audioStatus: sceneAudioSrc === "tts" ? "pending" : "skipped",
        audioUrl: null,
      }));

      ws.scenes.push(...newScenes);
      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.status(201).json(newScenes);
    } catch (error) { next(error); }
  });

  app.post("/api/videobook/:id/scenes/:sceneId/ai-describe", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const idx = ws.scenes.findIndex((s) => s.id === req.params.sceneId);
      if (idx < 0) { res.status(404).json({ error: "场景不存在。" }); return; }
      const scene = ws.scenes[idx];

      const prompt = `你是专业的漫剧场景描述师。请优化以下场景描述，使其更适合AI图像生成模型。

要求：
1. 补充视觉细节：光影、色调、构图、氛围
2. 明确角色表情和肢体语言
3. 描述背景环境
4. 保持原意，不改变核心内容
5. 控制在50-100字，简洁有画面感

只输出优化后的场景描述，不要Markdown，不要解释。

原文：${scene.scenePrompt}
说话人：${req.body?.speaker || ""}
情感：${req.body?.emotion || ""}
地点：${req.body?.location || ""}
镜头方向：${scene.cameraDirection || req.body?.cameraDirection || ""}`;

      const response = await callLLM("你是一个专业的漫剧场景描述师。", prompt);
      ws.scenes[idx].scenePrompt = response.trim();
      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.json(ws.scenes[idx]);
    } catch (error) { next(error); }
  });

  app.post("/api/videobook/:id/scenes/:sceneId/ai-t2i-prompt", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const idx = ws.scenes.findIndex((s) => s.id === req.params.sceneId);
      if (idx < 0) { res.status(404).json({ error: "场景不存在。" }); return; }
      const scene = ws.scenes[idx];

      const charDescriptions = scene.characterIds
        .map((cid) => {
          const c = ws.characters.find((ch) => ch.id === cid);
          if (!c) return null;
          // 合并 description 和 visualHint
          const descParts = [c.description, c.visualHint].filter(Boolean);
          // 如果有对应服饰，优先使用服饰的提示词
          const sceneEntry = scene.characterEntries?.find((e) => e.characterId === cid);
          const costume = sceneEntry?.costumeId
            ? (c.costumes ?? []).find((co) => co.id === sceneEntry.costumeId)
            : undefined;
          if (costume?.referenceImage) {
            descParts.push(`服装: ${costume.referenceImage}`);
          }
          return descParts.length > 0 ? `${c.name}: ${descParts.join("; ")}` : null;
        })
        .filter(Boolean)
        .join("\n");

      const prompt = `你是一位专业的AI绘画提示词工程师。请将场景描述转化为高质量的文生图（T2I）提示词。

要求：
1. 以英文输出，使用逗号分隔的关键词风格
2. 包含：画面主体、环境、光影、色调、构图、风格关键词
3. 加入质感和美术风格描述
4. 如果提供了角色描述，在提示词中准确描述角色外貌
5. 不含负面提示词
6. 控制在50-120词

只输出提示词，不要Markdown，不要解释。

场景描述：${scene.scenePrompt}
角色描述：${charDescriptions}`;

      const response = await callLLM("你是一个专业的AI绘画提示词工程师。", prompt);
      ws.scenes[idx].imagePrompt = response.trim();
      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.json(ws.scenes[idx]);
    } catch (error) { next(error); }
  });

  app.post("/api/videobook/:id/scenes/:sceneId/ai-i2v-prompt", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const idx = ws.scenes.findIndex((s) => s.id === req.params.sceneId);
      if (idx < 0) { res.status(404).json({ error: "场景不存在。" }); return; }
      const scene = ws.scenes[idx];

      const prompt = `你是一位专业的AI视频生成提示词工程师。请将场景描述转化为适合图生视频（I2V）的运动提示词。

要求：
1. 以英文输出
2. 描述画面中应该发生的运动：角色动作、镜头运动、环境变化
3. 包含运动速度和节奏描述
4. 保持与场景图像一致的角色位置和构图
5. 控制在20-60词

只输出提示词，不要Markdown，不要解释。

场景描述：${scene.scenePrompt}
运动描述：${req.body?.motionDescription || ""}`;

      const response = await callLLM("你是一个专业的AI视频生成提示词工程师。", prompt);
      ws.scenes[idx].videoPrompt = response.trim();
      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.json(ws.scenes[idx]);
    } catch (error) { next(error); }
  });

  app.post("/api/videobook/:id/scenes/:sceneId/ai-script", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const idx = ws.scenes.findIndex((s) => s.id === req.params.sceneId);
      if (idx < 0) { res.status(404).json({ error: "场景不存在。" }); return; }
      const scene = ws.scenes[idx];

      const characterList = ws.characters.map((c) => `${c.name}${c.description ? `（${c.description.slice(0, 50)}）` : ""}`).join("\n");
      const sceneCharacters = (scene.characterIds || [])
        .map((cid) => ws.characters.find((c) => c.id === cid)?.name)
        .filter(Boolean)
        .join("、");

      const prompt = `你是一位专业的漫剧编剧。请根据场景描述和角色信息，为这个漫剧场景编写台词脚本。

场景标题：${scene.title}
场景描述：${scene.scenePrompt}
出场角色：${sceneCharacters || "无特定角色"}

角色信息：
${characterList}

小说原文（重要！请充分参考）：
${scene.novelText || "无"}

编写要求：
1.【核心原则】充分参考小说原文中的对白内容和情感标注，保留原文对话的核心意思和情感，可以适当润色但不要偏离原意
2.【台词长度】不追求简洁，根据剧情需要自然表达，可长可短，关键是还原小说中角色的对话风格和情感
3.【旁白原则】漫剧以画面叙事为主，大部分场景描写和氛围渲染通过视频画面表达，不需要旁白。只有以下情况才使用旁白：
   - 背景信息介绍（如时间、地点、历史背景等）
   - 人物内心活动和心理描写
   - 画面无法直接表达的抽象概念
4.【情感保留】如果原文有[角色名|情感]标注，请在台词的emotion字段中保留该情感
5.【音效】音效描述要具体（如"脚步声由远及近"），但音效不是必须的，只有场景中确实有重要声音时才添加
6.【角色匹配】characterId 填角色名称，必须来自"出场角色"或"角色信息"列表
7.【台词格式】对话用 kind:"dialogue"，旁白用 kind:"voiceover"，音效用 kind:"sfx"

只输出严格JSON，不要Markdown，不要解释。
JSON结构：{"utterances":[{"kind":"dialogue|voiceover|sfx","characterId":"角色名或空","text":"台词文本","emotion":"情绪","description":"音效描述（仅sfx需要）"}]}`;

      const response = await callLLM("你是一个专业的漫剧编剧，擅长将小说对话改编为漫剧台词，保留原文情感和风格。", prompt);
      let parsed: { utterances?: Array<Record<string, unknown>> };
      try {
        parsed = JSON.parse(response.replace(/```json|```/g, "").trim());
      } catch {
        res.status(502).json({ error: "AI 返回了无法解析的内容，请重试。" });
        return;
      }

      if (!Array.isArray(parsed.utterances) || parsed.utterances.length === 0) {
        res.status(400).json({ error: "AI 未生成任何台词，请重试或手动添加。" });
        return;
      }

      const utterances: VideobookUtterance[] = (parsed.utterances || []).map((u): VideobookUtterance => {
        const kind = String(u.kind || "dialogue");
        const charName = String(u.characterId || "");
        const char = ws.characters.find((c) => c.name.trim().toLowerCase() === charName.trim().toLowerCase());
        return {
          id: `utt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          kind: (kind === "voiceover" || kind === "sfx" ? kind : "dialogue") as VideobookUtteranceKind,
          characterId: char ? char.id : undefined,
          text: String(u.text || ""),
          emotion: String(u.emotion || ""),
          description: String(u.description || ""),
          audioStatus: "pending",
        };
      }).filter((u: VideobookUtterance) => {
        if (u.kind === "dialogue" || u.kind === "voiceover") return Boolean(u.text && u.text.trim());
        return true;
      });

      if (utterances.length === 0) {
        res.status(400).json({ error: "AI 未生成任何台词，请重试或手动添加。" });
        return;
      }

      scene.utterances = utterances;
      scene.audioStatus = "pending";
      scene.audioUrl = null;
      scene.audioDuration = undefined;
      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.json({ utterances });
    } catch (error) { next(error); }
  });

  // ====== Phase 3.1: 小说解析引擎 ======

  app.post("/api/videobook/:id/parse-novel", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);

      let novelText = "";
      const textBody = String(req.body?.novelText || "").trim();
      const novelWsId = String(req.body?.novelWorkspaceId || "").trim();

      if (novelWsId) {
        const src = await readSingleWorkspace(novelWsId);
        if (src.type !== "novel") { res.status(400).json({ error: "源工作区不是小说类型。" }); return; }
        const np = src.novelProject;
        ws.sourceType = "novel";
        ws.sourceWorkspaceId = novelWsId;
        novelText = np.chapters.map((ch) => `# ${ch.title}\n${ch.content}`).join("\n\n");
      } else if (textBody) {
        novelText = textBody;
      } else {
        res.status(400).json({ error: "请提供 novelText 或 novelWorkspaceId。" }); return;
      }

      if (!novelText.trim()) { res.status(400).json({ error: "文本内容为空。" }); return; }

      const charsPrompt = `你是一位专业的小说分析专家。请分析以下小说文本，提取出所有角色及其外貌和服装描述。

输出 JSON 格式（只输出 JSON，不要 Markdown）：
{"characters":[{"name":"string","appearance":"string","costumes":[{"name":"string","description":"string"}]}]}

注意：
- appearance 是该角色的整体外貌描述
- costumes 是文本中描述的该角色穿着的服装（每套服装用name和description描述）
- 如果角色有换装，每个不同服装都列为一个 costume
- 最少提取 1 个角色`;

      const charactersRes = await callLLM("你是一个小说分析专家。", `${charsPrompt}\n\n小说文本：\n${novelText.slice(0, 8000)}`);

      let parsedChars: Array<{ name: string; appearance?: string; costumes?: Array<{ name: string; description: string }> }> = [];
      try {
        const cleaned = charactersRes.replace(/```json|```/g, "").trim();
        parsedChars = JSON.parse(cleaned).characters || [];
      } catch {
        parsedChars = [];
      }

      const existingNames = new Set(ws.characters.map((c) => c.name));
      const newVbChars: VideobookCharacter[] = [];
      for (const pc of parsedChars) {
        if (existingNames.has(pc.name)) continue;
        existingNames.add(pc.name);
        newVbChars.push({
          id: `char-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          name: pc.name,
          description: pc.appearance || "",
          costumes: (pc.costumes ?? []).map((co) => ({
            id: `cost-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            name: co.name || "默认",
            description: co.description || "",
            imageStatus: "pending",
          })),
          isStale: false,
        });
      }

      const chapters = novelText.split(/(?=^#|\n#{1,3}\s)/m).filter((c) => c.trim());

      const scenesResPrompt = `你是一位专业漫剧分镜师。请将以下小说文本按场景拆分。

对每个场景输出：
- title: 场景标题（10字内）
- scenePrompt: 场景描述（50-100字），含画面、角色位置、氛围
- characterNames: 该场景出场的角色名列表（用小说中的角色原名）

只输出 JSON 数组，不要 Markdown：
[{"title":"string","scenePrompt":"string","characterNames":["string"]}]

注意：每个场景要包含完整的叙事节拍，场景描述要可视化。如果文本中有多个段落可能属于同一场景，合并它们。`;

      const scenesRes = await callLLM("你是一个专业漫剧分镜师。", `${scenesResPrompt}\n\n小说文本：\n${novelText.slice(0, 12000)}`);

      let parsedScenes: Array<{ title: string; scenePrompt: string; characterNames?: string[] }> = [];
      try {
        const cleaned = scenesRes.replace(/```json|```/g, "").trim();
        const jsonStart = cleaned.indexOf("[");
        const jsonEnd = cleaned.lastIndexOf("]") + 1;
        parsedScenes = jsonStart >= 0 && jsonEnd > jsonStart
          ? JSON.parse(cleaned.slice(jsonStart, jsonEnd))
          : JSON.parse(cleaned);
      } catch {
        parsedScenes = [];
      }

      const nameToCharId = new Map<string, string>();
      for (const c of [...ws.characters, ...newVbChars]) {
        nameToCharId.set(c.name, c.id);
      }

      const sceneAudioSrc = ws.defaultAudioSource || "tts";
      const newScenes: VideobookScene[] = parsedScenes.map((s, i) => {
        const charIds: string[] = [];
        const charEntries: Array<{ characterId: string; costumeId?: string }> = [];
        for (const n of s.characterNames || []) {
          const cid = nameToCharId.get(n);
          if (cid) {
            charIds.push(cid);
            charEntries.push({ characterId: cid });
          }
        }
        return {
          id: `scene-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          order: i,
          title: s.title || `场景 ${i + 1}`,
          scenePrompt: s.scenePrompt || "",
          characterIds: charIds,
          characterEntries: charEntries.length > 0 ? charEntries : undefined,
          imageStatus: "pending",
          imageUrl: null, imageSource: null,
          videoStatus: "pending", videoUrl: null,
          audioSource: sceneAudioSrc,
          audioStatus: sceneAudioSrc === "tts" ? "pending" : "skipped",
          audioUrl: null,
        };
      });

      ws.characters.push(...newVbChars);
      ws.scenes = newScenes;
      ws.episodes = [{
        id: `ep-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        title: "全文",
        sequence: 0,
        sceneIds: newScenes.map((s) => s.id),
        status: "draft",
      }];
      ws.episodeCount = 1;
      ws.currentEpisode = 0;
      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.json({ characters: newVbChars, scenes: newScenes, episodes: ws.episodes });
    } catch (error) { next(error); }
  });

  // ====== Phase 3.2: 资产设计——批量生成角色定妆照 ======

  app.post("/api/videobook/:id/batch-generate-character-images", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      if (ws.characters.length === 0) { res.status(400).json({ error: "没有角色需要生成。" }); return; }

      const results: Array<{ characterId: string; name: string; costumeId?: string; status: string; imageUrl?: string }> = [];

      for (const char of ws.characters) {
        if (!char.imageUrl && !char.imagePrompt && !char.description) {
          results.push({ characterId: char.id, name: char.name, status: "skipped" });
          continue;
        }

        const outputDir = path.join(workspacesDir, "..", "videobook", ws.id, "images");
        try {
          // 如果已有 imagePrompt（从小说导入），直接使用；否则生成
          if (!char.imagePrompt) {
            const llmPrompt = `为角色"${char.name}"生成T2I提示词。角色描述：${char.description || char.visualHint || "无"}\n\n只输出英文提示词，不要解释。`;
            const generatedPrompt = await callLLM("你是一个AI绘画提示词工程师。", llmPrompt);
            if (generatedPrompt.trim()) {
              char.imagePrompt = generatedPrompt.trim();
            }
          }

          // Try to generate actual image via configured backend
          if (char.imagePrompt) {
            try {
              const { image: backend } = await backendForWs(ws);
              const result = await backend.generateImage({
                prompt: char.imagePrompt,
                outputDir,
                outputName: `${char.id}_portrait`,
                referenceImages: undefined,
              });
              char.imageUrl = result.imagePath;
              char.imagePrompt = result.provider === "comfyui" ? undefined : char.imagePrompt;
            } catch {
              // Backend not available, keep the prompt in imagePrompt
            }
          }

          results.push({ characterId: char.id, name: char.name, status: char.imageUrl ? "ready" : "prompt_only", imageUrl: char.imageUrl });
        } catch {
          results.push({ characterId: char.id, name: char.name, status: "error" });
        }

        for (const costume of char.costumes ?? []) {
          if (costume.referenceImage) continue;
          try {
            // 如果已有 referenceImage（从小说导入），直接使用；否则生成
            let generatedPrompt = costume.referenceImage;
            if (!generatedPrompt) {
              const costumeLlmPrompt = `为角色"${char.name}"的服装"${costume.name}"生成T2I提示词。\n服装描述：${costume.description}\n角色描述：${char.description || "无"}\n\n只输出英文提示词，不要解释。`;
              const prompt = await callLLM("你是一个AI绘画提示词工程师。", costumeLlmPrompt);
              if (prompt.trim()) {
                generatedPrompt = prompt.trim();
                costume.referenceImage = generatedPrompt;
                costume.imageStatus = "prompt_ready";
              }
            }
            // Try to generate actual costume image via configured backend
            if (generatedPrompt) {
              try {
                const { image: backend } = await backendForWs(ws);
                const result = await backend.generateImage({
                  prompt: generatedPrompt,
                  outputDir,
                  outputName: `${char.id}_${costume.id}_costume`,
                  referenceImages: char.imageUrl ? [{ imagePath: char.imageUrl, label: char.name }] : undefined,
                });
                costume.referenceImage = result.imagePath;
                costume.imageStatus = "ready";
              } catch {
                // keep prompt as reference
              }
            }
            results.push({ characterId: char.id, name: `${char.name}(${costume.name})`, costumeId: costume.id, status: costume.referenceImage && !costume.referenceImage.startsWith("prompt") ? "ready" : "prompt_only" });
          } catch {
            results.push({ characterId: char.id, name: `${char.name}(${costume.name})`, costumeId: costume.id, status: "error" });
          }
        }
      }

      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.json({ results, total: results.length, success: results.filter((r) => r.status === "ready").length, characters: ws.characters });
    } catch (error) { next(error); }
  });

  // ====== Single character image generation / regenerator ======

  app.post("/api/videobook/:id/characters/:charId/image", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const char = ws.characters.find((c) => c.id === req.params.charId);
      if (!char) { res.status(404).json({ error: "角色不存在。" }); return; }

      const outputDir = path.join(workspacesDir, "..", "videobook", ws.id, "images");
      const regenerate = req.body?.regenerate === true;

      if (regenerate) {
        char.imageUrl = undefined;
        char.imagePrompt = undefined;
      }

      try {
        if (!char.imagePrompt) {
          const llmPrompt = `为角色"${char.name}"生成T2I提示词。角色描述：${char.description || char.visualHint || "无"}\n\n只输出英文提示词，不要解释。`;
          const generatedPrompt = await callLLM("你是一个AI绘画提示词工程师。", llmPrompt);
          if (generatedPrompt.trim()) {
            char.imagePrompt = generatedPrompt.trim();
          }
        }

        if (char.imagePrompt) {
          const { image: backend } = await backendForWs(ws);
          const result = await backend.generateImage({
            prompt: char.imagePrompt,
            outputDir,
            outputName: `${char.id}_portrait`,
            referenceImages: undefined,
          });
          char.imageUrl = result.imagePath;
          char.imagePrompt = result.provider === "comfyui" ? undefined : char.imagePrompt;
        }

        ws.updatedAt = nowISO();
        await writeSingleWorkspaceAndUpdateIndex(ws);
        res.json(char);
      } catch (err: unknown) {
        ws.updatedAt = nowISO();
        await writeSingleWorkspaceAndUpdateIndex(ws);
        res.status(200).json({ ...char, imageStatus: "error", imageError: err instanceof Error ? err.message : String(err) });
      }
    } catch (error) { next(error); }
  });

  // ====== Phase 3.3: 两步分镜生成（Content Layer → Visual Layer） ======

  app.post("/api/videobook/:id/scenes/batch-two-step-storyboard", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const sceneIds: string[] = Array.isArray(req.body?.sceneIds)
        ? req.body.sceneIds
        : ws.scenes.filter((s) => !s.imagePrompt).map((s) => s.id);

      if (sceneIds.length === 0) { res.json({ message: "没有待处理的场景。", processed: 0 }); return; }

      let processed = 0;
      const errors: Array<{ sceneId: string; step: string; error: string }> = [];

      for (const sceneId of sceneIds) {
        const idx = ws.scenes.findIndex((s) => s.id === sceneId);
        if (idx < 0) continue;
        const scene = ws.scenes[idx];

        try {
          const charContext = scene.characterIds
            .map((cid) => {
              const c = ws.characters.find((ch) => ch.id === cid);
              if (!c) return null;
              const descParts = [c.description, c.visualHint].filter(Boolean);
              return descParts.length > 0 ? `${c.name}: ${descParts.join("; ")}` : null;
            })
            .filter(Boolean)
            .join("\n");

          // Step 1: Content Layer — enrich scene description
          const contentPrompt = `你是一位漫剧内容层编剧。请根据场景描述和角色信息，丰富该场景的内容描述。

要求：
1. 补充角色情绪和互动
2. 描述氛围和叙事节奏
3. 保持可视化，适合后续生成视觉提示词
4. 中文输出，30-80字

只输出内容描述，不要解释。

场景描述：${scene.scenePrompt || scene.title}
角色：${charContext || "无特定角色"}`;

          const contentLayer = await callLLM("你是一个漫剧内容层编剧，擅长丰富场景的情感氛围。", contentPrompt);

          // Step 2: Visual Layer — generate T2I prompt from content
          const t2iPrompt = `你是一位专业的AI绘画提示词工程师。请将场景描述转化为高质量的文生图（T2I）提示词。

要求：
1. 以英文输出
2. 包含：角色特征描述、环境细节、光影氛围、构图视角
3. 加入风格词：cinematic lighting, detailed, high quality
4. 控制在50-80词

只输出提示词，不要Markdown，不要解释。

内容层描述：${contentLayer}
场景标题：${scene.title}`;

          const imagePrompt = await callLLM("你是一个AI绘画提示词工程师。", t2iPrompt);

          // Step 3: Visual Layer — generate I2V prompt
          const i2vPrompt = `你是一位专业的AI视频生成提示词工程师。请将场景描述转化为适合图生视频（I2V）的运动提示词。

要求：
1. 以英文输出
2. 描述画面中应该发生的运动：角色动作、镜头运动、环境变化
3. 控制在20-60词

只输出提示词，不要Markdown，不要解释。

场景描述：${contentLayer}`;

          const videoPrompt = await callLLM("你是一个AI视频生成提示词工程师。", i2vPrompt);

          scene.scenePrompt = contentLayer.trim();
          scene.imagePrompt = imagePrompt.trim();
          scene.videoPrompt = videoPrompt.trim();
          processed++;
        } catch (err: unknown) {
          errors.push({
            sceneId,
            step: "storyboard",
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.json({ message: `处理完成 ${processed}/${sceneIds.length} 个场景`, processed, errors: errors.length > 0 ? errors : undefined });
    } catch (error) { next(error); }
  });

  // ====== Phase 5: 任务队列 ======

  app.post("/api/videobook/:id/tasks", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const type = String(req.body?.type || "") as TaskType;
      const validTypes: TaskType[] = ["character_image", "costume_image", "scene_image", "scene_video", "scene_audio", "episode_export"];
      if (!validTypes.includes(type)) { res.status(400).json({ error: `无效任务类型: ${type}` }); return; }

      const task = await createTask({
        workspaceId: ws.id,
        type,
        payload: (req.body?.payload as Record<string, unknown>) || {},
      });
      res.status(201).json(task);
    } catch (error) { next(error); }
  });

  app.get("/api/videobook/:id/tasks", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const status = req.query.status as string | undefined;
      const type = req.query.type as string | undefined;
      const tasks = await listTasks(ws.id, {
        status: status as Task["status"] | undefined,
        type: type as TaskType | undefined,
      });
      res.json(tasks);
    } catch (error) { next(error); }
  });

  app.patch("/api/videobook/:id/tasks/:taskId", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const status = req.body?.status as Task["status"] | undefined;
      if (!status) { res.status(400).json({ error: "status 字段必填。" }); return; }
      const task = await updateTask(ws.id, req.params.taskId, {
        status,
        result: req.body?.result as Record<string, unknown> | undefined,
        error: req.body?.error as string | undefined,
      });
      if (!task) { res.status(404).json({ error: "任务不存在。" }); return; }
      res.json(task);
    } catch (error) { next(error); }
  });

  // ====== Phase 5.3: 一键全流程 ======

  app.post("/api/videobook/:id/pipeline", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const steps: string[] = [];
      const taskIds: string[] = [];

      // Step 0: Two-step storyboard generation (generates imagePrompt/videoPrompt for scenes without them)
      const storyboardSceneIds = ws.scenes
        .filter((s) => !s.imagePrompt && s.scenePrompt)
        .map((s) => s.id);
      if (storyboardSceneIds.length > 0) {
        try {
          await fetch(`http://127.0.0.1:${serverPort}/api/videobook/${ws.id}/scenes/batch-two-step-storyboard`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sceneIds: storyboardSceneIds }),
          });
          steps.push("storyboard");
        } catch {
          // Non-fatal: continue with existing scene data
        }
      }

      // Step 1: Generate character images
      if (ws.characters.some((c) => !c.imageUrl && !c.imagePrompt)) {
        const task = await createTask({ workspaceId: ws.id, type: "character_image", payload: {} });
        taskIds.push(task.id);
        steps.push("character_image");
      }

      // Step 2: Generate costume images
      if (ws.characters.some((c) => (c.costumes ?? []).some((co) => !co.referenceImage))) {
        const task = await createTask({ workspaceId: ws.id, type: "costume_image", payload: {} });
        taskIds.push(task.id);
        steps.push("costume_image");
      }

      // Step 3: Generate scene images (first frame + last frame)
      const sceneIds = ws.scenes.filter((s) => s.imageStatus !== "ready").map((s) => s.id);
      if (sceneIds.length > 0) {
        const task = await createTask({ workspaceId: ws.id, type: "scene_image", payload: { sceneIds } });
        taskIds.push(task.id);
        steps.push("scene_image");
      }

      // Step 4: Generate scene audio (TTS mode only)
      const audioSceneIds = ws.scenes
        .filter((s) => (s.audioSource || ws.defaultAudioSource || "tts") === "tts" && s.audioStatus !== "ready")
        .map((s) => s.id);
      if (audioSceneIds.length > 0) {
        const task = await createTask({ workspaceId: ws.id, type: "scene_audio", payload: { sceneIds: audioSceneIds } });
        taskIds.push(task.id);
        steps.push("scene_audio");
      }

      // Step 5: Generate scene videos
      const videoSceneIds = ws.scenes
        .filter((s) => s.imageUrl && s.videoStatus !== "ready")
        .map((s) => s.id);
      if (videoSceneIds.length > 0) {
        const task = await createTask({ workspaceId: ws.id, type: "scene_video", payload: { sceneIds: videoSceneIds } });
        taskIds.push(task.id);
        steps.push("scene_video");
      }

      res.status(201).json({
        message: `已创建 ${taskIds.length} 个任务`,
        steps,
        taskIds,
      });
    } catch (error) { next(error); }
  });

  // ====== Worker: 后台处理 pending 任务 ======

  let workerRunning = false;
  async function processNextTask(): Promise<void> {
    if (workerRunning) return;
    workerRunning = true;
    try {
      const task = getNextPendingTaskSync();
      if (!task) { workerRunning = false; return; }

      await updateTask(task.workspaceId, task.id, { status: "running" });

      try {
        const ws = await readSingleWorkspace(task.workspaceId) as StoredVideobookWorkspace;
        if (ws.type !== "videobook") throw new Error("Not a videobook workspace");

        if (task.type === "character_image" || task.type === "costume_image") {
          const res = await fetch(`http://127.0.0.1:${serverPort}/api/videobook/${task.workspaceId}/batch-generate-character-images`, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
          });
          const data = await res.json();
          await updateTask(task.workspaceId, task.id, { status: "completed", result: data });
        } else if (task.type === "scene_image") {
          const sceneIds = (task.payload?.sceneIds as string[]) || [];
          const res = await fetch(`http://  127.0.0.1:${serverPort}/api/videobook/${task.workspaceId}/scenes/batch-images`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sceneIds }),
          });
          const data = await res.json();
          await updateTask(task.workspaceId, task.id, { status: "completed", result: { scenesCount: sceneIds.length } });
        } else if (task.type === "scene_audio") {
          const sceneIds = (task.payload?.sceneIds as string[]) || [];
          for (const sid of sceneIds) {
            await fetch(`http://  127.0.0.1:${serverPort}/api/videobook/${task.workspaceId}/scenes/${sid}/audio`, {
              method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
            });
          }
          await updateTask(task.workspaceId, task.id, { status: "completed", result: { scenesCount: sceneIds.length } });
        } else if (task.type === "scene_video") {
          const sceneIds = (task.payload?.sceneIds as string[]) || [];
          const res = await fetch(`http://  127.0.0.1:${serverPort}/api/videobook/${task.workspaceId}/scenes/batch-videos`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sceneIds }),
          });
          const data = await res.json();
          await updateTask(task.workspaceId, task.id, { status: "completed", result: { scenesCount: sceneIds.length } });
        } else if (task.type === "episode_export") {
          const episodeId = task.payload?.episodeId as string;
          const format = (task.payload?.format as string) || "video";
          const res = await fetch(`http://  127.0.0.1:${serverPort}/api/videobook/${task.workspaceId}/render`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ episodeId, format }),
          });
          const data = await res.json();
          await updateTask(task.workspaceId, task.id, { status: "completed", result: data });
        }
      } catch (err: unknown) {
        await updateTask(task.workspaceId, task.id, {
          status: "failed",
          error: err instanceof Error ? err.message : String(err),
        });
      }
    } finally {
      workerRunning = false;
    }
  }

  // Poll every 5 seconds for pending tasks
  setInterval(processNextTask, 5000);

  // ====== Backend 检测 ======

  app.post("/api/comfyui/check", async (req, res, next) => {
    try {
      const url = String(req.body?.url || "http://127.0.0.1:8188");
      const backend = getComfyUIBackend(
        url,
        path.join(import.meta.dirname, "../comfyui/templates/t2i_scene_api.json"),
        path.join(import.meta.dirname, "../comfyui/templates/i2v_video_api.json"),
      );
      const alive = await backend.healthCheck();
      res.json({ alive, url });
    } catch (error) { next(error); }
  });

  app.get("/api/comfyui/workflows", (_req, res, next) => {
    try {
      res.json({ workflows: listWorkflows() });
    } catch (error) { next(error); }
  });

  app.get("/api/comfyui/system-stats", async (req, res, next) => {
    try {
      const url = String(req.query.url || "http://127.0.0.1:8188");
      const client = new ComfyUIClient(url);
      const stats = await client.getSystemStats();
      res.json(stats);
    } catch (error) { next(error); }
  });
}
