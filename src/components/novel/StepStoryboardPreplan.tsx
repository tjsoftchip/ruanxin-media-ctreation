import { useState, useCallback, useMemo } from "react";
import { FileText, X } from "lucide-react";
import type { NovelProject, NovelStoryboard, NovelStoryboardScene } from "../../types/novel";
import SceneDetailSidebar from "./StoryboardPreplan/SceneDetailSidebar";
import StatisticsPanel from "./StoryboardPreplan/StatisticsPanel";
import ChapterColumn from "./StoryboardPreplan/ChapterColumn";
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
  const [showMoveModal, setShowMoveModal] = useState(false);
  const [moveTargetChapterId, setMoveTargetChapterId] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  const getSb = useCallback(
    (chapterId: string) => storyboards.find((s) => s.chapterId === chapterId),
    [storyboards]
  );

  // Memoized scene lookup for performance
  const allScenes = useMemo(() => storyboards.flatMap(sb => sb.scenes), [storyboards]);
  const findSceneById = useCallback((sceneId: string) => allScenes.find(s => s.id === sceneId), [allScenes]);

  const updateStoryboards = useCallback(
    (newSbs: NovelStoryboard[]) => onUpdate({ storyboards: newSbs }),
    [onUpdate]
  );

  const handleGenerate = useCallback(
    async (chapterId: string, skipClearGenerating?: boolean) => {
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
        setError(null);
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
        setError(`生成失败: ${e instanceof Error ? e.message : '未知错误'}`);
      }
      if (!skipClearGenerating) setGenerating(null);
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

  const handleSceneMove = useCallback(
    (sceneId: string, sourceChapterId: string, targetChapterId: string) => {
      const sourceSb = getSb(sourceChapterId);
      const targetSb = getSb(targetChapterId);
      
      if (!sourceSb) return;
      
      const sceneToMove = sourceSb.scenes.find(s => s.id === sceneId);
      if (!sceneToMove) return;
      
      // Remove scene from source chapter
      const newSourceSb = { ...sourceSb, scenes: sourceSb.scenes.filter(s => s.id !== sceneId) };
      
      // Add scene to target chapter
      const newTargetSb = targetSb 
        ? { ...targetSb, scenes: [...targetSb.scenes, sceneToMove] }
        : { ...createStoryboard(targetChapterId), scenes: [sceneToMove] };
      
      // Update storyboards
      const newStoryboards = storyboards.map(sb => {
        if (sb.chapterId === sourceChapterId) return newSourceSb;
        if (sb.chapterId === targetChapterId) return newTargetSb;
        return sb;
      }).filter((sb) => sb.scenes.length > 0);
      
      // If target chapter didn't have a storyboard, add it
      if (!targetSb) {
        newStoryboards.push(newTargetSb);
      }
      
      updateStoryboards(newStoryboards);
    },
    [storyboards, getSb, updateStoryboards]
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
    setIsSelectMode(false);
  }, [selectedScenes, storyboards, updateStoryboards]);

  const handleBatchMove = useCallback(() => {
    if (selectedScenes.size === 0) return;
    setShowMoveModal(true);
  }, [selectedScenes]);

  const handleConfirmBatchMove = useCallback(() => {
    if (selectedScenes.size === 0 || !moveTargetChapterId) return;

    // Collect scenes to move
    const scenesToMove: NovelStoryboardScene[] = [];
    const newStoryboards = storyboards.map(sb => {
      const scenesToKeep = sb.scenes.filter(s => {
        if (selectedScenes.has(s.id)) {
          scenesToMove.push(s);
          return false;
        }
        return true;
      });
      return { ...sb, scenes: scenesToKeep };
    }).filter(sb => sb.scenes.length > 0);

    // Add scenes to target chapter (immutable update)
    const updated = newStoryboards.map(sb =>
      sb.chapterId === moveTargetChapterId
        ? { ...sb, scenes: [...sb.scenes, ...scenesToMove] }
        : sb
    );
    const hasTarget = newStoryboards.some(sb => sb.chapterId === moveTargetChapterId);
    if (!hasTarget) {
      updated.push({
        id: `storyboard-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        chapterId: moveTargetChapterId,
        scenes: scenesToMove,
      });
    }

    updateStoryboards(updated);
    setSelectedScenes(new Set());
    setIsSelectMode(false);
    setShowMoveModal(false);
    setMoveTargetChapterId("");
  }, [selectedScenes, moveTargetChapterId, storyboards, updateStoryboards]);

  const handleAIGenerateAll = useCallback(async () => {
    // Generate storyboard for all chapters that don't have one
    const chaptersWithoutSb = chapters.filter(ch => !getSb(ch.id));
    if (chaptersWithoutSb.length === 0) return;

    setGenerating("all");
    setError(null);
    try {
      for (const ch of chaptersWithoutSb) {
        await handleGenerate(ch.id, true);
      }
    } catch (e) {
      console.error("Batch generation failed:", e);
      setError(`批量生成失败: ${e instanceof Error ? e.message : '未知错误'}`);
    }
    setGenerating(null);
  }, [chapters, getSb, handleGenerate]);

  const handleOpenDetail = useCallback((sceneId: string) => {
    setDetailSceneId(sceneId);
    setShowDetailSidebar(true);
  }, []);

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

      {error && (
        <div style={errorStyle}>
          <span>{error}</span>
          <button onClick={() => setError(null)} style={errorCloseStyle}>×</button>
        </div>
      )}

      {chapters.length === 0 ? (
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: "rgba(197,164,93,0.3)" }}>
          请先在「章节大纲」步骤中规划章节
        </div>
      ) : (
        <div style={{ 
          flex: 1, 
          overflowX: "auto", 
          overflowY: "hidden", 
          display: "flex", 
          flexDirection: "row", 
          gap: 12, 
          alignItems: "flex-start", 
          padding: "0 0 16px 0",
          minHeight: 0
        }}>
          {chapters.map((ch) => {
            const sb = getSb(ch.id);
            const expanded = expandedChapter === ch.id;
            return (
              <ChapterColumn
                key={ch.id}
                chapter={ch}
                storyboard={sb ?? null}
                characters={characters}
                isExpanded={expanded}
                isSelectMode={isSelectMode}
                selectedScenes={selectedScenes}
                generating={generating === ch.id}
                onToggleExpand={() => setExpandedChapter(expanded ? null : ch.id)}
                onGenerate={() => handleGenerate(ch.id)}
                onAddScene={() => handleAddScene(ch.id)}
                onUpdateScene={(sceneId, updates) => handleUpdateScene(ch.id, sceneId, updates)}
                onDeleteScene={(sceneId) => handleDeleteScene(ch.id, sceneId)}
                onOpenDetail={handleOpenDetail}
                onToggleSceneSelect={handleToggleSceneSelection}
                onSceneMove={handleSceneMove}
              />
            );
          })}
        </div>
      )}
      
      <SceneDetailSidebar
        scene={detailSceneId ? findSceneById(detailSceneId) ?? null : null}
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

      {/* Batch Move Modal */}
      {showMoveModal && (
        <div style={modalOverlayStyle}>
          <div style={modalStyle}>
            <div style={modalHeaderStyle}>
              <span style={modalTitleStyle}>移动选中的场景</span>
              <button
                onClick={() => {
                  setShowMoveModal(false);
                  setMoveTargetChapterId("");
                }}
                style={modalCloseButtonStyle}
              >
                <X size={14} />
              </button>
            </div>
            <div style={modalBodyStyle}>
              <p style={modalTextStyle}>
                选中了 {selectedScenes.size} 个场景，请选择目标章节：
              </p>
              <select
                value={moveTargetChapterId}
                onChange={(e) => setMoveTargetChapterId(e.target.value)}
                style={modalSelectStyle}
              >
                <option value="">-- 选择目标章节 --</option>
                {chapters.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.title || `第 ${ch.order + 1} 章`}
                  </option>
                ))}
              </select>
            </div>
            <div style={modalFooterStyle}>
              <button
                onClick={() => {
                  setShowMoveModal(false);
                  setMoveTargetChapterId("");
                }}
                style={modalCancelButtonStyle}
              >
                取消
              </button>
              <button
                onClick={handleConfirmBatchMove}
                disabled={!moveTargetChapterId}
                style={moveTargetChapterId ? modalConfirmButtonStyle : modalConfirmDisabledStyle}
              >
                确认移动
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const modalOverlayStyle: React.CSSProperties = {
  position: "fixed",
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  background: "rgba(0,0,0,0.6)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  zIndex: 1000,
};

const modalStyle: React.CSSProperties = {
  background: "rgba(18,18,16,0.95)",
  borderRadius: 8,
  border: "1px solid rgba(197,164,93,0.2)",
  width: 400,
  maxWidth: "90vw",
};

const modalHeaderStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "14px 16px",
  borderBottom: "1px solid rgba(197,164,93,0.1)",
};

const modalTitleStyle: React.CSSProperties = {
  color: "#c5a45d",
  fontSize: 14,
  fontWeight: 600,
};

const modalCloseButtonStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  width: 24,
  height: 24,
  background: "transparent",
  border: "none",
  borderRadius: 4,
  color: "rgba(197,164,93,0.5)",
  cursor: "pointer",
};

const modalBodyStyle: React.CSSProperties = {
  padding: "16px",
};

const modalTextStyle: React.CSSProperties = {
  margin: "0 0 12px 0",
  color: "rgba(236,230,210,0.8)",
  fontSize: 13,
};

const modalSelectStyle: React.CSSProperties = {
  width: "100%",
  padding: "8px 12px",
  background: "rgba(9,9,8,0.5)",
  border: "1px solid rgba(197,164,93,0.15)",
  borderRadius: 4,
  color: "#ece6d2",
  fontSize: 13,
  fontFamily: "inherit",
  outline: "none",
  cursor: "pointer",
};

const modalFooterStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "flex-end",
  gap: 8,
  padding: "12px 16px",
  borderTop: "1px solid rgba(197,164,93,0.1)",
};

const modalCancelButtonStyle: React.CSSProperties = {
  padding: "6px 14px",
  background: "rgba(197,164,93,0.08)",
  border: "1px solid rgba(197,164,93,0.15)",
  borderRadius: 4,
  color: "#c5a45d",
  fontSize: 12,
  cursor: "pointer",
  fontFamily: "inherit",
};

const modalConfirmButtonStyle: React.CSSProperties = {
  padding: "6px 14px",
  background: "rgba(197,164,93,0.15)",
  border: "1px solid rgba(197,164,93,0.3)",
  borderRadius: 4,
  color: "#c5a45d",
  fontSize: 12,
  cursor: "pointer",
  fontFamily: "inherit",
};

const modalConfirmDisabledStyle: React.CSSProperties = {
  ...modalConfirmButtonStyle,
  opacity: 0.5,
  cursor: "not-allowed",
};

const errorStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "8px 12px",
  background: "rgba(200,80,60,0.1)",
  border: "1px solid rgba(200,80,60,0.25)",
  borderRadius: 4,
  color: "rgba(200,80,60,0.9)",
  fontSize: 12,
  marginBottom: 12,
  flexShrink: 0,
};

const errorCloseStyle: React.CSSProperties = {
  background: "transparent",
  border: "none",
  color: "rgba(200,80,60,0.7)",
  cursor: "pointer",
  fontSize: 16,
  lineHeight: 1,
  padding: 0,
};
