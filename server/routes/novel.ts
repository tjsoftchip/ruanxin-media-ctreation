import type { Express, NextFunction } from "express";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { addWorkspaceToIndex, readSingleWorkspace, workspacesDir, writeSingleWorkspaceAndUpdateIndex, normalizeStoredWorkspace, syncAudiobookWorkspaceFromChapter } from "../services/storage.js";
import { saveAudioToFile, resolveWorkspaceAudioUrls } from "../services/audio.js";
import { createId } from "../services/fs.js";
import type { NovelChapter, NovelCharacter, NovelProject, NovelSegment, StoredNovelWorkspace, StoredAudiobookWorkspace, WorkspaceIndex, StoredWorkspace, AudiobookChapter, AudiobookCharacter, AudiobookSegment, StoredVideobookWorkspace, VideobookScene, VideobookCharacter, VideobookEpisode, VideobookCostume, VideobookAudioSource } from "../types.js";

function parseNovelSegments(text: string, characters: NovelCharacter[], chapterId: string): NovelSegment[] {
  const lines = text.split("\n").filter((line) => line.trim());
  const segments: NovelSegment[] = [];
  const speakerMap = new Map(characters.map((c) => [c.name, c.id]));

  for (const line of lines) {
    const match = line.match(/^\[([^\]]+)\]\s*(.+)$/);
    if (!match) {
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

export function registerNovelRoutes(app: Express): void {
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
        virtualChapters: [],
        knowledge: [],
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

  app.post("/api/novel/import", async (req, res, next) => {
    try {
      const now = new Date().toISOString();
      const title = String(req.body?.title || "").trim() || "导入的小说";
      const content = String(req.body?.content || "").trim();

      if (!content) {
        res.status(400).json({ error: "小说内容不能为空。" });
        return;
      }

      const lines = content.split("\n");
      const chapters: NovelChapter[] = [];
      let currentChapter: { title: string; content: string[] } | null = null;

      for (const line of lines) {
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
          if (!currentChapter) {
            currentChapter = { title: "正文", content: [] };
          }
          currentChapter.content.push(line);
        }
      }
      if (currentChapter && currentChapter.content.length > 0) {
        chapters.push({
          id: createId("chapter"),
          title: currentChapter.title,
          summary: "",
          content: currentChapter.content.join("\n").trim(),
          order: chapters.length
        });
      }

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
        virtualChapters: [],
        knowledge: [],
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

  app.get("/api/novel/:id/export-audiobook/check", async (req, res, next) => {
    try {
      let novelWs: StoredWorkspace;
      try {
        novelWs = await readSingleWorkspace(req.params.id);
      } catch (error) {
        const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
        if (code === "ENOENT") {
          res.status(404).json({ error: "小说工作区不存在。" });
          return;
        }
        throw error;
      }
      if (novelWs.type !== "novel") {
        res.status(404).json({ error: "小说工作区不存在。" });
        return;
      }

      const np = novelWs.novelProject;
      const expectedName = `${np.title} - 有声书`;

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
          // ignore
        }
      }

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

  app.post("/api/novel/:id/export-audiobook", async (req, res, next) => {
    try {
      let novelWs: StoredWorkspace;
      try {
        novelWs = await readSingleWorkspace(req.params.id);
      } catch (error) {
        const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
        if (code === "ENOENT") {
          res.status(404).json({ error: "小说工作区不存在。" });
          return;
        }
        throw error;
      }
      if (novelWs.type !== "novel") {
        res.status(404).json({ error: "小说工作区不存在。" });
        return;
      }

      const np = novelWs.novelProject;
      const now = new Date().toISOString();
      const body = req.body as { mode?: "new" | "merge"; targetWorkspaceId?: string; chapterIds?: string[] } | undefined;
      const isMerge = body?.mode === "merge" && body?.targetWorkspaceId;

      function buildCharacters(): AudiobookCharacter[] {
        const chars: AudiobookCharacter[] = [];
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

      if (isMerge) {
        let targetWs: StoredWorkspace;
        try {
          targetWs = await readSingleWorkspace(body!.targetWorkspaceId!);
        } catch (error) {
          const code = typeof error === "object" && error && "code" in error ? (error as { code?: string }).code : "";
          if (code === "ENOENT") {
            res.status(404).json({ error: "目标有声书工作区不存在。" });
            return;
          }
          throw error;
        }
        if (targetWs.type !== "audiobook") {
          res.status(404).json({ error: "目标有声书工作区不存在。" });
          return;
        }

        const selectedChapterIds = new Set(body!.chapterIds || []);
        if (selectedChapterIds.size === 0) {
          res.status(400).json({ error: "请至少选择一个要更新的章节。" });
          return;
        }

        let updatedCount = 0;
        let addedCount = 0;

        for (const chapter of np.chapters) {
          if (!selectedChapterIds.has(chapter.id)) continue;

          const newAbChapter = buildChapter(chapter);
          const existingIdx = targetWs.chapters.findIndex((ec) => ec.id === chapter.id);

          if (existingIdx >= 0) {
            newAbChapter.products = targetWs.chapters[existingIdx].products;
            newAbChapter.createdAt = targetWs.chapters[existingIdx].createdAt;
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

        const newChars = buildCharacters();
        for (const newChar of newChars) {
          const existingChar = targetWs.characters.find((c) =>
            c.id === newChar.id
            || (newChar.roleType === "narrator" && c.roleType === "narrator")
            || (newChar.name === "旁白" && c.name === "旁白")
          );
          if (existingChar) {
            existingChar.name = newChar.name;
            existingChar.gender = newChar.gender;
            existingChar.age = newChar.age;
            existingChar.personality = newChar.personality;
            existingChar.voiceTraits = newChar.voiceTraits;
            existingChar.roleType = newChar.roleType;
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

        res.status(200).json({
          workspace: targetWs,
          summary: {
            chaptersUpdated: updatedCount,
            chaptersAdded: addedCount,
            mode: "merge" as const
          }
        });
        return;
      }

      const audiobookCharacters = buildCharacters();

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

      const audiobookChapters: AudiobookChapter[] = [];
      for (const chapter of np.chapters) {
        audiobookChapters.push(buildChapter(chapter));
      }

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

  // ====== 导出到漫剧 ======

  app.post("/api/novel/:id/export-videobook", async (req, res, next) => {
    try {
      const novelWs = await readSingleWorkspace(req.params.id);
      if (novelWs.type !== "novel") { res.status(400).json({ error: "源工作区不是小说类型。" }); return; }
      const np = novelWs.novelProject;
      const now = new Date().toISOString();

      const videobookId = createId("videobook");
      const sceneAudioSrc: VideobookAudioSource = "tts";

      const chars: VideobookCharacter[] = np.characters.map((c: NovelCharacter) => ({
        id: c.id,
        name: c.name,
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
        isStale: false,
      }));

      let sceneIndex = 0;
      const scenes: VideobookScene[] = [];
      const episodes: VideobookEpisode[] = [];

      const storyboards = np.storyboards ?? [];

      for (const ch of np.chapters) {
        const episodeId = `ep-${ch.id}`;
        const episodeSceneIds: string[] = [];
        const sb = storyboards.find((s) => s.chapterId === ch.id);

        if (sb && sb.scenes.length > 0) {
          for (const sbScene of sb.scenes) {
            const sceneId = `scene-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
            episodeSceneIds.push(sceneId);

            const characterEntries = sbScene.characterEntries.map((e) => ({
              characterId: e.characterId,
              costumeId: e.costumeId || undefined,
            }));

            const imagePrompt = sbScene.description
              ? `Scene: ${sbScene.title}. ${sbScene.description}`
              : undefined;

            scenes.push({
              id: sceneId,
              order: sceneIndex++,
              episodeId,
              title: sbScene.title || `${ch.title} - 场景 ${episodeSceneIds.length}`,
              scenePrompt: sbScene.description || "",
              novelText: sbScene.description || "",
              characterIds: characterEntries.map((e) => e.characterId),
              characterEntries,
              imagePrompt,
              imageStatus: "pending",
              imageUrl: null,
              imageSource: null,
              videoStatus: "pending",
              videoUrl: null,
              audioSource: sceneAudioSrc,
              audioStatus: sceneAudioSrc === "tts" ? "pending" : "skipped",
              audioUrl: null,
              transition: "cut",
              shots: undefined,
            });
          }
        } else {
          const chapterText = ch.content;
          const paragraphs = chapterText.split("\n").filter((l) => l.trim());
          for (const p of paragraphs) {
            const sceneId = `scene-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
            episodeSceneIds.push(sceneId);

            // 只分配场景文本中实际提到的角色
            const mentionedChars = chars.filter((c) => p.includes(c.name));
            const charEntries = mentionedChars.map((c) => ({ characterId: c.id }));

            scenes.push({
              id: sceneId,
              order: sceneIndex++,
              episodeId,
              title: `${ch.title} - 场景 ${episodeSceneIds.length}`,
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
              transition: "cut",
              shots: undefined,
            });
          }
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

      const videobookWs: StoredVideobookWorkspace = {
        id: videobookId,
        type: "videobook",
        name: `${np.title} - 漫剧`,
        sourceType: "novel",
        sourceWorkspaceId: req.params.id,
        scenes,
        characters: chars,
        episodes,
        defaultAudioSource: sceneAudioSrc,
        comfyuiUrl: "http://127.0.0.1:8188",
        status: "scenes",
        episodeCount: episodes.length,
        currentEpisode: 0,
        createdAt: now,
        updatedAt: now,
      };

      await addWorkspaceToIndex(videobookWs);
      res.status(201).json({ workspaceId: videobookId });
    } catch (error) {
      next(error);
    }
  });
}
