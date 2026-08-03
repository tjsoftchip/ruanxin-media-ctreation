import { useState, useCallback } from "react";
import { FileText, Sparkles, Loader2 } from "lucide-react";
import type { NovelProject, NovelStoryboard, NovelStoryboardScene } from "../../types/novel";
import SceneDetailSidebar from "./StoryboardPreplan/SceneDetailSidebar";
import StatisticsPanel from "./StoryboardPreplan/StatisticsPanel";
import ChapterColumn from "./StoryboardPreplan/ChapterColumn";
import SceneCard from "./StoryboardPreplan/SceneCard";
import OperationBar from "./StoryboardPreplan/OperationBar";

interface StepStoryboardPreplanProps {
  project: NovelProject;
  onUpdate: (updates: Partial<NovelProject>) => void;
}

function createStoryboardScene(title: string, description: string): NovelStoryboardScene {
  return {
    id: `sbscene-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    description,
    characterEntries: [],
    estimatedShots: 1,
  };
}

function createStoryboard(chapterId: string): NovelStoryboard {
  return {
    id: `storyboard-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    chapterId,
    scenes: [],
  };
}

export default function StepStoryboardPreplan({ project, onUpdate }: StepStoryboardPreplanProps) {
  const chapters = project.chapters ?? [];
  const characters = project.characters ?? [];
  const storyboards = project.storyboards ?? [];
  
  // New state management
  const [expandedChapter, setExpandedChapter] = useState<string | null>(null);
  const [showDetailSidebar, setShowDetailSidebar] = useState(false);
  const [detailSceneId, setDetailSceneId] = useState<string | null>(null);
  const [generating, setGenerating] = useState<string | null>(null);
  const [selectedScenes, setSelectedScenes] = useState<Set<string>>(new Set());
  const [isSelectMode, setIsSelectMode] = useState(false);

  const getSb = useCallback(
    (chapterId: string) => storyboards.find((s) => s.chapterId === chapterId),
    [storyboards]
  );

  const updateStoryboards = useCallback(
    (newSbs: NovelStoryboard[]) => onUpdate({ storyboards: newSbs }),
    [onUpdate]
  );

  const handleGenerate = useCallback(
    async (chapterId: string) => {
      setGenerating(chapterId);
      const chapter = chapters.find((c) => c.id === chapterId);
      if (!chapter) { setGenerating(null); return; }

      const charContext = characters
        .map((c) => `- ${c.name} (${c.role}): ${c.appearance || c.personality || "无描述"}${(c.costumes?.length ?? 0) > 0 ? ` 服装: ${c.costumes!.map((co) => co.name).join(", ")}` : ""}`)
        .join("\n");

      const prompt = `基于以下小说章节内容，分析并生成分镜预规划。

章节：${chapter.title || `第 ${chapter.order + 1} 章`}
章节摘要：${chapter.summary || "无摘要"}

可用角色：
${charContext || "无角色"}

请以 JSON 格式输出场景列表，每个场景包含：
- title: 场景标题
- description: 场景描述（含视觉信息）
- characterEntries: 该场景出场角色列表 [{characterId: "角色名", costumeId: "服装名"}]
- estimatedShots: 预估镜头数

输出格式示例：
[
  {"title": "森林相遇", "description": "清晨阳光透过树叶", "characterEntries": [{"characterId": "小明", "costumeId": "便服"}], "estimatedShots": 2}
]

注意：costumeId 可选，使用角色已有的服装名。请直接输出 JSON 数组，不要加 markdown 代码块标记。`;

      try {
        const res = await fetch("/api/llm/chat", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: [
              { role: "system", content: "You are a storyboard planning assistant. Output only valid JSON." },
              { role: "user", content: prompt },
            ],
            temperature: 0.3,
          }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json() as { content: string };
        const raw = data.content.trim();
        const jsonStart = raw.indexOf("[");
        const jsonEnd = raw.lastIndexOf("]") + 1;
        const jsonStr = jsonStart >= 0 && jsonEnd > jsonStart ? raw.slice(jsonStart, jsonEnd) : raw;
        const scenes: Array<{ title: string; description: string; characterEntries?: Array<{ characterId: string; costumeId?: string }>; estimatedShots?: number }> = JSON.parse(jsonStr);

        const existing = getSb(chapterId);
        const newScenes = scenes.map((s, i) => ({
          ...createStoryboardScene(s.title || `场景${i + 1}`, s.description || ""),
          characterEntries: (s.characterEntries ?? []).map((e) => ({
            characterId: characters.find((c) => c.name === e.characterId || c.name.includes(e.characterId))?.id ?? e.characterId,
            costumeId: characters.find((c) => (c.costumes ?? []).some((co) => co.name === e.costumeId))
              ?.costumes?.find((co) => co.name === e.costumeId)?.id ?? e.costumeId,
          })),
          estimatedShots: s.estimatedShots ?? 1,
        }));

        const newSb: NovelStoryboard = existing
          ? { ...existing, scenes: newScenes }
          : { ...createStoryboard(chapterId), scenes: newScenes };

        const others = storyboards.filter((s) => s.chapterId !== chapterId);
        updateStoryboards([...others, newSb]);
        setExpandedChapter(chapterId);
      } catch (e) {
        console.error("Storyboard generation failed:", e);
      }
      setGenerating(null);
    },
    [chapters, characters, storyboards, getSb, updateStoryboards]
  );

  const handleAddScene = useCallback(
    (chapterId: string) => {
      const sb = getSb(chapterId);
      if (!sb) {
        const newSb = { ...createStoryboard(chapterId), scenes: [createStoryboardScene("新场景", "")] };
        updateStoryboards([...storyboards, newSb]);
      } else {
        const newSb = { ...sb, scenes: [...sb.scenes, createStoryboardScene("新场景", "")] };
        updateStoryboards(storyboards.map((s) => (s.chapterId === chapterId ? newSb : s)));
      }
      setExpandedChapter(chapterId);
    },
    [storyboards, getSb, updateStoryboards]
  );

  const handleUpdateScene = useCallback(
    (chapterId: string, sceneId: string, updates: Partial<NovelStoryboardScene>) => {
      const sb = getSb(chapterId);
      if (!sb) return;
      const newSb = {
        ...sb,
        scenes: sb.scenes.map((s) => (s.id === sceneId ? { ...s, ...updates } : s)),
      };
      updateStoryboards(storyboards.map((s) => (s.chapterId === chapterId ? newSb : s)));
    },
    [storyboards, getSb, updateStoryboards]
  );

  const handleDeleteScene = useCallback(
    (chapterId: string, sceneId: string) => {
      const sb = getSb(chapterId);
      if (!sb) return;
      const newSb = { ...sb, scenes: sb.scenes.filter((s) => s.id !== sceneId) };
      updateStoryboards(storyboards.map((s) => (s.chapterId === chapterId ? newSb : s)));
    },
    [storyboards, getSb, updateStoryboards]
  );

  const handleCharToggle = useCallback(
    (chapterId: string, sceneId: string, characterId: string) => {
      const sb = getSb(chapterId);
      if (!sb) return;
      const scene = sb.scenes.find((s) => s.id === sceneId);
      if (!scene) return;
      const exists = scene.characterEntries.find((e) => e.characterId === characterId);
      const newEntries = exists
        ? scene.characterEntries.filter((e) => e.characterId !== characterId)
        : [...scene.characterEntries, { characterId, costumeId: undefined }];
      handleUpdateScene(chapterId, sceneId, { characterEntries: newEntries });
    },
    [storyboards, getSb, handleUpdateScene]
  );

  const handleCostumeChange = useCallback(
    (chapterId: string, sceneId: string, characterId: string, costumeId: string | undefined) => {
      const sb = getSb(chapterId);
      if (!sb) return;
      const scene = sb.scenes.find((s) => s.id === sceneId);
      if (!scene) return;
      const newEntries = scene.characterEntries.map((e) =>
        e.characterId === characterId ? { ...e, costumeId } : e
      );
      handleUpdateScene(chapterId, sceneId, { characterEntries: newEntries });
    },
    [storyboards, getSb, handleUpdateScene]
  );

  const handleToggleSceneSelection = useCallback(
    (sceneId: string) => {
      setSelectedScenes(prev => {
        const next = new Set(prev);
        if (next.has(sceneId)) {
          next.delete(sceneId);
        } else {
          next.add(sceneId);
        }
        return next;
      });
    },
    []
  );

  const handleBatchDelete = useCallback(() => {
    if (selectedScenes.size === 0) return;
    const newStoryboards = storyboards.map(sb => ({
      ...sb,
      scenes: sb.scenes.filter(s => !selectedScenes.has(s.id)),
    }));
    updateStoryboards(newStoryboards);
    setSelectedScenes(new Set());
  }, [selectedScenes, storyboards, updateStoryboards]);

  const handleBatchMove = useCallback(() => {
    // Placeholder for batch move - to be implemented with target chapter selection
    console.log("Batch move scenes:", Array.from(selectedScenes));
  }, [selectedScenes]);

  const handleAIGenerateAll = useCallback(async () => {
    // Generate storyboard for all chapters that don't have one
    const chaptersWithoutSb = chapters.filter(ch => !getSb(ch.id));
    if (chaptersWithoutSb.length === 0) return;

    setGenerating("all");
    for (const ch of chaptersWithoutSb) {
      await handleGenerate(ch.id);
    }
    setGenerating(null);
  }, [chapters, getSb, handleGenerate]);

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: "1 1 0%", minHeight: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 16, flexShrink: 0 }}>
        <FileText size={18} color="#c5a45d" />
        <h3 style={{ color: "#c5a45d", margin: 0, fontSize: 15, fontWeight: 600 }}>分镜预规划</h3>
      </div>
      <StatisticsPanel
        storyboards={storyboards}
        characters={characters}
        chapters={chapters}
      />

      <OperationBar
        selectedScenes={selectedScenes}
        isSelectMode={isSelectMode}
        onToggleSelectMode={() => {
          setIsSelectMode(!isSelectMode);
          if (isSelectMode) setSelectedScenes(new Set());
        }}
        onBatchDelete={handleBatchDelete}
        onBatchMove={handleBatchMove}
        onAIGenerateAll={handleAIGenerateAll}
        generating={generating}
      />

      {chapters.length === 0 ? (
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: "rgba(197,164,93,0.3)" }}>
          请先在「章节大纲」步骤中规划章节
        </div>
      ) : (
        <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 12 }}>
          {chapters.map((ch) => {
            const sb = getSb(ch.id);
            const expanded = expandedChapter === ch.id;
            return (
              <ChapterColumn
                key={ch.id}
                chapter={ch}
                storyboard={sb ?? null}
                isExpanded={expanded}
                onToggle={() => setExpandedChapter(expanded ? null : ch.id)}
                onGenerate={() => handleGenerate(ch.id)}
                onAddScene={() => handleAddScene(ch.id)}
                generating={generating === ch.id}
              >

                {expanded && sb && sb.scenes.map((scene) => (
                  <SceneCard
                    key={scene.id}
                    scene={scene}
                    characters={characters}
                    onUpdate={(updates) => handleUpdateScene(ch.id, scene.id, updates)}
                    onDelete={() => handleDeleteScene(ch.id, scene.id)}
                    onCharToggle={(characterId) => handleCharToggle(ch.id, scene.id, characterId)}
                    onCostumeChange={(characterId, costumeId) => handleCostumeChange(ch.id, scene.id, characterId, costumeId)}
                    isSelected={selectedScenes.has(scene.id)}
                    isSelectMode={isSelectMode}
                    onToggleSelect={() => handleToggleSceneSelection(scene.id)}
                  />
                ))}
                {expanded && !sb && (
                  <div style={{ padding: "0 12px 12px" }}>
                    <button onClick={() => handleGenerate(ch.id)} disabled={generating === ch.id} style={btnPrimary}>
                      {generating === ch.id ? <Loader2 size={11} className="spin" /> : <Sparkles size={11} />}
                      {generating === ch.id ? "AI 分析章节中..." : "AI 生成分镜预规划"}
                    </button>
                  </div>
                )}
              </ChapterColumn>
            );
          })}
        </div>
      )}
      
      <SceneDetailSidebar
        scene={detailSceneId ? storyboards.flatMap(sb => sb.scenes).find(s => s.id === detailSceneId) ?? null : null}
        characters={characters}
        isOpen={showDetailSidebar}
        onClose={() => setShowDetailSidebar(false)}
        onSave={(sceneId, updates) => {
          // Find which chapter this scene belongs to
          for (const sb of storyboards) {
            const scene = sb.scenes.find(s => s.id === sceneId);
            if (scene) {
              handleUpdateScene(sb.chapterId, sceneId, updates);
              break;
            }
          }
        }}
      />
    </div>
  );
}

const btnPrimary: React.CSSProperties = {
  display: "inline-flex", alignItems: "center", gap: 4,
  padding: "6px 14px", background: "rgba(197,164,93,0.1)", border: "1px solid rgba(197,164,93,0.2)",
  borderRadius: 4, color: "#c5a45d", fontSize: 12, cursor: "pointer", fontFamily: "inherit",
};
