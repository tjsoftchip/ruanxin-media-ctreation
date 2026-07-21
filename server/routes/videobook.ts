import type { Express, NextFunction } from "express";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { addWorkspaceToIndex, readSingleWorkspace, workspacesDir, writeSingleWorkspaceAndUpdateIndex, normalizeStoredWorkspace } from "../services/storage.js";
import { createId } from "../services/fs.js";
import { saveAudioToFile, resolveWorkspaceAudioUrls } from "../services/audio.js";
import type { VideobookScene, VideobookCharacter, StoredVideobookWorkspace, StoredAudiobookWorkspace, NovelProject, WorkspaceIndex, StoredWorkspace, NovelCharacter, NovelSegment } from "../types.js";
import { ComfyUIClient } from "../comfyui/client.js";
import { composePage, writePagesToPdf } from "../services/comic.js";
import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { createWriteStream, existsSync } from "node:fs";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

function createSceneId(): string {
  return `scene-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function nowISO(): string {
  return new Date().toISOString();
}

function readVideobookOr404(id: string): Promise<StoredVideobookWorkspace> {
  return readSingleWorkspace(id).then((ws) => {
    if (ws.type !== "videobook") throw Object.assign(new Error("Videobook workspace not found."), { status: 404 });
    return ws as StoredVideobookWorkspace;
  });
}

export function registerVideobookRoutes(app: Express): void {
  // ====== CRUD ======

  app.post("/api/videobook", async (req, res, next) => {
    try {
      const now = nowISO();
      const name = String(req.body?.name || "").trim() || `新漫剧 ${new Date().toLocaleString("zh-CN", { hour12: false })}`;
      const workspace: StoredVideobookWorkspace = {
        id: createId("videobook"),
        type: "videobook",
        name,
        sourceType: null,
        sourceWorkspaceId: null,
        scenes: [],
        characters: [],
        audioSource: "mimo-tts",
        comfyuiUrl: "http://127.0.0.1:8188",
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
        audioSource: req.body?.audioSource ?? ws.audioSource,
        comfyuiUrl: String(req.body?.comfyuiUrl ?? ws.comfyuiUrl),
        status: req.body?.status ?? ws.status,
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
      const scenes: VideobookScene[] = paragraphs.map((p, i) => ({
        id: createSceneId(),
        order: i,
        title: `场景 ${i + 1}`,
        scenePrompt: p.trim(),
        cameraDirection: undefined,
        characterIds: [],
        imageStatus: "pending",
        imageUrl: null,
        imageSource: null,
        imagePrompt: undefined,
        videoStatus: "pending",
        videoUrl: null,
        videoDuration: undefined,
        audioStatus: "pending",
        audioUrl: null,
        audioDuration: undefined,
        panelLayout: undefined,
        transition: undefined,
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
        description: c.appearance || c.personality,
      }));
      ws.characters = chars;

      let sceneIndex = 0;
      const scenes: VideobookScene[] = [];
      for (const ch of np.chapters) {
        const segs = ch.segments?.length ? ch.segments : [];
        const chapterText = ch.content;
        const paragraphs = chapterText.split("\n").filter((l) => l.trim());
        for (const p of paragraphs) {
          scenes.push({
            id: createSceneId(),
            order: sceneIndex++,
            title: `${ch.title} - 场景 ${sceneIndex}`,
            scenePrompt: p.trim(),
            cameraDirection: undefined,
            characterIds: chars.map((c) => c.id),
            imageStatus: "pending",
            imageUrl: null,
            imageSource: null,
            imagePrompt: undefined,
            videoStatus: "pending",
            videoUrl: null,
            videoDuration: undefined,
            audioStatus: "pending",
            audioUrl: null,
            audioDuration: undefined,
            panelLayout: undefined,
            transition: undefined,
          });
        }
      }
      ws.scenes = scenes;
      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.json(ws);
    } catch (error) { next(error); }
  });

  // ====== 场景管理 ======

  app.post("/api/videobook/:id/scenes", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const scene: VideobookScene = {
        id: createSceneId(),
        order: ws.scenes.length,
        title: String(req.body?.title || `场景 ${ws.scenes.length + 1}`),
        scenePrompt: String(req.body?.scenePrompt || ""),
        cameraDirection: req.body?.cameraDirection,
        characterIds: Array.isArray(req.body?.characterIds) ? req.body.characterIds : [],
        imageStatus: "pending",
        imageUrl: null,
        imageSource: null,
        imagePrompt: undefined,
        videoStatus: "pending",
        videoUrl: null,
        videoDuration: undefined,
        audioStatus: "pending",
        audioUrl: null,
        audioDuration: undefined,
        panelLayout: undefined,
        transition: undefined,
      };
      ws.scenes.push(scene);
      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.status(201).json(scene);
    } catch (error) { next(error); }
  });

  app.put("/api/videobook/:id/scenes/:sceneId", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const idx = ws.scenes.findIndex((s) => s.id === req.params.sceneId);
      if (idx < 0) { res.status(404).json({ error: "场景不存在。" }); return; }
      ws.scenes[idx] = { ...ws.scenes[idx], ...req.body, id: ws.scenes[idx].id };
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
      const paragraphs = text.split("\n").filter((l) => l.trim());
      const newScenes: VideobookScene[] = paragraphs.map((p, i) => ({
        id: createSceneId(),
        order: ws.scenes.length + i,
        title: `场景 ${ws.scenes.length + i + 1}`,
        scenePrompt: p.trim(),
        cameraDirection: undefined,
        characterIds: Array.isArray(req.body?.characterIds) ? req.body.characterIds : [],
        imageStatus: "pending",
        imageUrl: null,
        imageSource: null,
        imagePrompt: undefined,
        videoStatus: "pending",
        videoUrl: null,
        videoDuration: undefined,
        audioStatus: "pending",
        audioUrl: null,
        audioDuration: undefined,
        panelLayout: undefined,
        transition: undefined,
      }));
      ws.scenes.push(...newScenes);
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
      await writeSingleWorkspaceAndUpdateIndex(ws);

      const prompt = req.body?.prompt || ws.scenes[idx].scenePrompt;
      const client = new ComfyUIClient(ws.comfyuiUrl);
      const t2iTemplate = ComfyUIClient.loadTemplate(
        path.join(import.meta.dirname, "../comfyui/templates/t2i_scene_api.json")
      );
      const workflow = ComfyUIClient.injectInputs(t2iTemplate, {
        PROMPT: prompt,
        CHECKPOINT: String(req.body?.checkpoint || ""),
      });
      const promptId = await client.queueWorkflow(workflow);
      const history = await client.waitForResult(promptId);
      const images = history.outputs?.["7"]?.images || history.outputs?.[Object.keys(history.outputs)[0]]?.images;
      if (!images?.length) throw new Error("ComfyUI 未返回图片。");

      const imgData = await client.downloadResult(images[0].filename, images[0].subfolder, images[0].type);
      const outputDir = path.join(workspacesDir, "..", "videobook", ws.id, "images");
      await mkdir(outputDir, { recursive: true });
      const ext = path.extname(images[0].filename) || ".png";
      const outputPath = path.join(outputDir, `${ws.scenes[idx].id}${ext}`);
      await writeFile(outputPath, Buffer.from(imgData));

      ws.scenes[idx].imageUrl = outputPath;
      ws.scenes[idx].imageStatus = "ready";
      ws.scenes[idx].imageSource = "comfyui-t2i";
      ws.scenes[idx].imagePrompt = prompt;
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
      const sceneIds: string[] = Array.isArray(req.body?.sceneIds)
        ? req.body.sceneIds
        : ws.scenes.filter((s) => s.imageStatus !== "ready").map((s) => s.id);

      for (const sceneId of sceneIds) {
        const idx = ws.scenes.findIndex((s) => s.id === sceneId);
        if (idx < 0) continue;
        ws.scenes[idx].imageStatus = "generating";
      }
      await writeSingleWorkspaceAndUpdateIndex(ws);

      const client = new ComfyUIClient(ws.comfyuiUrl);
      const t2iTemplate = ComfyUIClient.loadTemplate(
        path.join(import.meta.dirname, "../comfyui/templates/t2i_scene_api.json")
      );

      for (const sceneId of sceneIds) {
        const idx = ws.scenes.findIndex((s) => s.id === sceneId);
        if (idx < 0) continue;
        try {
          const prompt = ws.scenes[idx].scenePrompt;
          const workflow = ComfyUIClient.injectInputs(t2iTemplate, { PROMPT: prompt });
          const promptId = await client.queueWorkflow(workflow);
          const history = await client.waitForResult(promptId);
          const images = history.outputs?.["7"]?.images || history.outputs?.[Object.keys(history.outputs)[0]]?.images;
          if (images?.length) {
            const imgData = await client.downloadResult(images[0].filename, images[0].subfolder, images[0].type);
            const outputDir = path.join(workspacesDir, "..", "videobook", ws.id, "images");
            await mkdir(outputDir, { recursive: true });
            const ext = path.extname(images[0].filename) || ".png";
            const outputPath = path.join(outputDir, `${sceneId}${ext}`);
            await writeFile(outputPath, Buffer.from(imgData));
            ws.scenes[idx].imageUrl = outputPath;
            ws.scenes[idx].imageStatus = "ready";
            ws.scenes[idx].imageSource = "comfyui-t2i";
          }
        } catch {
          ws.scenes[idx].imageStatus = "error";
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

      const client = new ComfyUIClient(ws.comfyuiUrl);
      const i2vTemplate = ComfyUIClient.loadTemplate(
        path.join(import.meta.dirname, "../comfyui/templates/i2v_video_api.json")
      );
      const uploadedName = await client.uploadImage(ws.scenes[idx].imageUrl!);
      const workflow = ComfyUIClient.injectInputs(i2vTemplate, {
        PROMPT: req.body?.prompt || ws.scenes[idx].scenePrompt,
        INPUT_IMAGE: uploadedName,
      });
      const promptId = await client.queueWorkflow(workflow);
      const history = await client.waitForResult(promptId);
      const videos = history.outputs?.["45"]?.videos || history.outputs?.[Object.keys(history.outputs).find((k) => history.outputs[k]?.videos) || ""]?.videos;

      if (!videos?.length) throw new Error("ComfyUI 未返回视频。");

      const videoData = await client.downloadResult(videos[0].filename, videos[0].subfolder, videos[0].type);
      const outputDir = path.join(workspacesDir, "..", "videobook", ws.id, "videos");
      await mkdir(outputDir, { recursive: true });
      const ext = path.extname(videos[0].filename) || ".mp4";
      const outputPath = path.join(outputDir, `${ws.scenes[idx].id}${ext}`);
      await writeFile(outputPath, Buffer.from(videoData));

      ws.scenes[idx].videoUrl = outputPath;
      ws.scenes[idx].videoStatus = "ready";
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

      for (const sceneId of sceneIds) {
        const idx = ws.scenes.findIndex((s) => s.id === sceneId);
        if (idx >= 0) ws.scenes[idx].videoStatus = "generating";
      }
      await writeSingleWorkspaceAndUpdateIndex(ws);

      const client = new ComfyUIClient(ws.comfyuiUrl);
      const i2vTemplate = ComfyUIClient.loadTemplate(
        path.join(import.meta.dirname, "../comfyui/templates/i2v_video_api.json")
      );

      for (const sceneId of sceneIds) {
        const idx = ws.scenes.findIndex((s) => s.id === sceneId);
        if (idx < 0 || !ws.scenes[idx].imageUrl) continue;
        try {
          const uploadedName = await client.uploadImage(ws.scenes[idx].imageUrl!);
          const workflow = ComfyUIClient.injectInputs(i2vTemplate, {
            PROMPT: ws.scenes[idx].scenePrompt,
            INPUT_IMAGE: uploadedName,
          });
          const promptId = await client.queueWorkflow(workflow);
          const history = await client.waitForResult(promptId);
          const videos = history.outputs?.["45"]?.videos || history.outputs?.[Object.keys(history.outputs).find((k) => history.outputs[k]?.videos) || ""]?.videos;
          if (videos?.length) {
            const videoData = await client.downloadResult(videos[0].filename, videos[0].subfolder, videos[0].type);
            const outputDir = path.join(workspacesDir, "..", "videobook", ws.id, "videos");
            await mkdir(outputDir, { recursive: true });
            const ext = path.extname(videos[0].filename) || ".mp4";
            const outputPath = path.join(outputDir, `${sceneId}${ext}`);
            await writeFile(outputPath, Buffer.from(videoData));
            ws.scenes[idx].videoUrl = outputPath;
            ws.scenes[idx].videoStatus = "ready";
          }
        } catch {
          ws.scenes[idx].videoStatus = "error";
        }
      }

      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.json(ws);
    } catch (error) { next(error); }
  });

  // ====== 音频 ======

  app.post("/api/videobook/:id/scenes/:sceneId/audio", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const idx = ws.scenes.findIndex((s) => s.id === req.params.sceneId);
      if (idx < 0) { res.status(404).json({ error: "场景不存在。" }); return; }

      ws.scenes[idx].audioStatus = "generating";
      await writeSingleWorkspaceAndUpdateIndex(ws);
      ws.scenes[idx].audioStatus = "ready";
      ws.updatedAt = nowISO();
      await writeSingleWorkspaceAndUpdateIndex(ws);
      res.json(ws.scenes[idx]);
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

      const pagePaths: string[] = [];
      const scenesPerPage = 4;
      for (let i = 0; i < scenesWithImages.length; i += scenesPerPage) {
        const batch = scenesWithImages.slice(i, i + scenesPerPage);
        const layout = batch.length <= 1 ? "single" : batch.length <= 2 ? "split-2" : batch.length <= 4 ? "grid-4" : "grid-6";
        const pageNum = Math.floor(i / scenesPerPage) + 1;
        const panels = batch.map((s) => ({
          sceneId: s.id,
          imagePath: s.imageUrl!,
          caption: s.panelLayout?.caption || s.title,
          gridPosition: s.panelLayout?.gridPosition || { row: 0, col: 0, rowSpan: 1, colSpan: 1 },
        }));
        const pagePath = await composePage(panels, layout as never, outputDir, pageNum);
        pagePaths.push(pagePath);
      }

      res.json({ pageCount: pagePaths.length, pages: pagePaths });
    } catch (error) { next(error); }
  });

  app.post("/api/videobook/:id/render", async (req, res, next) => {
    try {
      const ws = await readVideobookOr404(req.params.id);
      const format = String(req.query.format || "video");
      const outputDir = path.join(workspacesDir, "..", "videobook", ws.id, "output");
      await mkdir(outputDir, { recursive: true });

      if (format === "comic") {
        const scenesWithImages = ws.scenes.filter((s) => s.imageUrl);
        const pagePaths: string[] = [];
        const scenesPerPage = 4;
        for (let i = 0; i < scenesWithImages.length; i += scenesPerPage) {
          const batch = scenesWithImages.slice(i, i + scenesPerPage);
          const layout = batch.length <= 1 ? "single" : batch.length <= 2 ? "split-2" : batch.length <= 4 ? "grid-4" : "grid-6";
          const pageNum = Math.floor(i / scenesPerPage) + 1;
          const panels = batch.map((s) => ({
            sceneId: s.id,
            imagePath: s.imageUrl!,
            caption: s.panelLayout?.caption || s.title,
            gridPosition: s.panelLayout?.gridPosition || { row: 0, col: 0, rowSpan: 1, colSpan: 1 },
          }));
          const pagePath = await composePage(panels, layout as never, path.join(workspacesDir, "..", "videobook", ws.id, "comic-pages"), pageNum);
          pagePaths.push(pagePath);
        }
        const pdfPath = path.join(outputDir, `${ws.name}.pdf`);
        await writePagesToPdf(pagePaths, pdfPath);
        res.json({ format: "comic", outputPath: pdfPath, pageCount: pagePaths.length });
        return;
      }

      if (format === "video" || format === "audiobook-comic") {
        if (!existsSync("ffmpeg") && !existsSync("/usr/bin/ffmpeg") && !existsSync("/usr/local/bin/ffmpeg")) {
          res.status(400).json({ error: "FFmpeg 未安装，无法合成视频。" });
          return;
        }

        const sceneClips: string[] = [];
        for (const scene of ws.scenes) {
          if (format === "video" && scene.videoUrl) {
            sceneClips.push(scene.videoUrl);
          } else if (scene.imageUrl) {
            const imageClip = path.join(outputDir, `clip_${scene.id}.mp4`);
            const audioInput = scene.audioUrl ? `-i ${scene.audioUrl}` : "";
            const duration = scene.audioDuration ? `-t ${scene.audioDuration}` : "-t 5";
            await execFileAsync("ffmpeg", [
              "-loop", "1", "-i", scene.imageUrl,
              ...(scene.audioUrl ? ["-i", scene.audioUrl] : []),
              "-c:v", "libx264", "-t", scene.audioDuration ? String(scene.audioDuration) : "5",
              "-pix_fmt", "yuv420p", "-y", imageClip,
            ]);
            sceneClips.push(imageClip);
          }
        }

        if (!sceneClips.length) { res.status(400).json({ error: "没有可合成的场景。" }); return; }

        const listPath = path.join(outputDir, "concat_list.txt");
        const listContent = sceneClips.map((c) => `file '${c}'`).join("\n");
        await writeFile(listPath, listContent);

        const outputPath = path.join(outputDir, `${ws.name}.mp4`);
        await execFileAsync("ffmpeg", [
          "-f", "concat", "-safe", "0", "-i", listPath,
          "-c", "copy", "-y", outputPath,
        ]);
        res.json({ format, outputPath, sceneCount: sceneClips.length });
        return;
      }

      res.status(400).json({ error: `不支持的格式: ${format}。可选: video, comic, audiobook-comic` });
    } catch (error) { next(error); }
  });

  // ====== ComfyUI 检测 ======

  app.post("/api/comfyui/check", async (req, res, next) => {
    try {
      const url = String(req.body?.url || "http://127.0.0.1:8188");
      const client = new ComfyUIClient(url);
      const alive = await client.checkAlive();
      res.json({ alive, url });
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
