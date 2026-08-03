import { useState, useCallback } from "react";
import { FileText, Sparkles, Loader2, ChevronDown, ChevronRight, Plus, Trash2 } from "lucide-react";
import type { NovelProject, NovelStoryboard, NovelStoryboardScene } from "../../types/novel";
import SceneDetailSidebar from "./StoryboardPreplan/SceneDetailSidebar";

interface StepStoryboardPreplanProps {
  project: NovelProject;
  onUpdate: (updates: Partial<NovelProject>) => void;
}

interface StoryboardState {
  expandedChapter: string | null;
  selectedScenes: Set<string>;
  isDragging: boolean;
  dragTarget: string | null;
  showDetailSidebar: boolean;
  detailSceneId: string | null;
  generating: string | null;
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
  const [selectedScenes, setSelectedScenes] = useState<Set<string>>(new Set());
  const [isDragging, setIsDragging] = useState(false);
  const [dragTarget, setDragTarget] = useState<string | null>(null);
  const [showDetailSidebar, setShowDetailSidebar] = useState(false);
  const [detailSceneId, setDetailSceneId] = useState<string | null>(null);
  const [generating, setGenerating] = useState<string | null>(null);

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

  const totalScenes = storyboards.reduce((sum, sb) => sum + sb.scenes.length, 0);
  const totalShots = storyboards.reduce((sum, sb) => sum + sb.scenes.reduce((s, sc) => s + (sc.estimatedShots ?? 1), 0), 0);
  
  const handleOpenDetail = useCallback((sceneId: string) => {
    setDetailSceneId(sceneId);
    setShowDetailSidebar(true);
  }, []);

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: "1 1 0%", minHeight: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 16, flexShrink: 0 }}>
        <FileText size={18} color="#c5a45d" />
        <h3 style={{ color: "#c5a45d", margin: 0, fontSize: 15, fontWeight: 600 }}>分镜预规划</h3>
        <span style={{ color: "rgba(197,164,93,0.4)", fontSize: 12, marginLeft: 4 }}>
          {chapters.length > 0 ? `${storyboards.length}/${chapters.length} 章 · ${totalScenes} 场景 · ${totalShots} 镜头` : "请先完成大纲和章节规划"}
        </span>
      </div>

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
              <div key={ch.id} style={{
                background: "rgba(9,9,8,0.4)", borderRadius: 8,
                border: "1px solid rgba(197,164,93,0.08)", overflow: "hidden",
              }}>
                {/* Chapter Header */}
                <div
                  onClick={() => setExpandedChapter(expanded ? null : ch.id)}
                  style={{
                    display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap",
                    padding: "12px 14px", cursor: "pointer",
                    background: expanded ? "rgba(197,164,93,0.04)" : "transparent",
                    minHeight: 40,
                  }}
                >
                  {expanded ? <ChevronDown size={13} color="#c5a45d" /> : <ChevronRight size={13} color="rgba(197,164,93,0.4)" />}
                  <span style={{
                    color: "#f2ead5", fontSize: 13, fontWeight: 500,
                    flex: "1 1 auto", minWidth: 60, overflow: "hidden",
                    textOverflow: "ellipsis", whiteSpace: "nowrap",
                  }}>
                    {ch.title || `第 ${ch.order + 1} 章`}
                  </span>
                  <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0, flexWrap: "wrap" }}>
                    {sb && (
                      <span style={{ color: "rgba(197,164,93,0.4)", fontSize: 11, whiteSpace: "nowrap" }}>
                        {sb.scenes.length} 场景 · {sb.scenes.reduce((s, sc) => s + (sc.estimatedShots ?? 1), 0)} 镜头
                      </span>
                    )}
                    {!sb && (
                      <button
                        onClick={(e) => { e.stopPropagation(); handleGenerate(ch.id); }}
                        disabled={generating === ch.id}
                        style={btnSmall}
                      >
                        {generating === ch.id ? <Loader2 size={10} className="spin" /> : <Sparkles size={10} />}
                        {generating === ch.id ? "分析中..." : "AI 分析"}
                      </button>
                    )}
                    {sb && (
                      <button onClick={(e) => { e.stopPropagation(); handleAddScene(ch.id); }} style={btnSmall}>
                        <Plus size={10} />添加场景
                      </button>
                    )}
                  </div>
                </div>

                {/* Scenes */}
                {expanded && sb && sb.scenes.map((scene) => {
                  const char = characters.find((c) => c.id === scene.characterEntries[0]?.characterId);
                  return (
                    <div key={scene.id} style={{
                      margin: "0 12px 20px", padding: 20,
                      background: "rgba(197,164,93,0.03)", borderRadius: 6,
                      border: "1px solid rgba(197,164,93,0.1)",
                      minHeight: 300,
                    }}>
                      <div style={{ display: "flex", gap: 8, marginBottom: 8, alignItems: "center" }}>
                        <input
                          value={scene.title}
                          onChange={(e) => handleUpdateScene(ch.id, scene.id, { title: e.target.value })}
                          style={inputStyle}
                          placeholder="场景标题"
                        />
                        <input
                          type="number"
                          value={scene.estimatedShots}
                          onChange={(e) => handleUpdateScene(ch.id, scene.id, { estimatedShots: Math.max(1, parseInt(e.target.value) || 1) })}
                          style={{ ...inputStyle, width: 60, textAlign: "center" }}
                          title="预估镜头数"
                          min={1}
                        />
                        <button onClick={() => handleDeleteScene(ch.id, scene.id)} style={btnSmallDanger}>
                          <Trash2 size={12} />
                        </button>
                      </div>
                      <textarea
                        value={scene.description}
                        onChange={(e) => handleUpdateScene(ch.id, scene.id, { description: e.target.value })}
                        style={{ ...inputStyle, width: "100%", minHeight: 60, resize: "vertical", marginBottom: 10 }}
                        placeholder="场景描述（视觉信息、氛围、镜头方向等）"
                      />
                      {/* Character assignment */}
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                        {characters.map((c) => {
                          const entry = scene.characterEntries.find((e) => e.characterId === c.id);
                          const selected = !!entry;
                          return (
                            <div key={c.id} style={{
                              display: "flex", alignItems: "center", gap: 3,
                              padding: "4px 10px", borderRadius: 4, fontSize: 12, cursor: "pointer",
                              background: selected ? "rgba(197,164,93,0.15)" : "rgba(197,164,93,0.08)",
                              border: `1px solid ${selected ? "rgba(197,164,93,0.35)" : "rgba(197,164,93,0.18)"}`,
                              color: selected ? "#c5a45d" : "rgba(236,230,210,0.65)",
                            }}
                              onClick={() => handleCharToggle(ch.id, scene.id, c.id)}
                            >
                              <span>{c.name}</span>
                              {selected && (c.costumes ?? []).length > 0 && (
                                <select
                                  value={entry?.costumeId ?? ""}
                                  onChange={(e) => handleCostumeChange(ch.id, scene.id, c.id, e.target.value || undefined)}
                                  onClick={(e) => e.stopPropagation()}
                                  style={{
                                    background: "rgba(197,164,93,0.1)",
                                    border: "1px solid rgba(197,164,93,0.2)",
                                    borderRadius: 4,
                                    color: "#c5a45d",
                                    fontSize: 12,
                                    padding: "2px 6px",
minHeight: 32,
                                    maxWidth: 100,
                                    cursor: "pointer", fontFamily: "inherit",
                                  }}
                                >
                                  <option value="">默认</option>
                                  {(c.costumes ?? []).map((co) => (
                                    <option key={co.id} value={co.id}>{co.name}</option>
                                  ))}
                                </select>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
                {expanded && !sb && (
                  <div style={{ padding: "0 12px 12px" }}>
                    <button onClick={() => handleGenerate(ch.id)} disabled={generating === ch.id} style={btnPrimary}>
                      {generating === ch.id ? <Loader2 size={11} className="spin" /> : <Sparkles size={11} />}
                      {generating === ch.id ? "AI 分析章节中..." : "AI 生成分镜预规划"}
                    </button>
                  </div>
                )}
              </div>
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

const inputStyle: React.CSSProperties = {
  padding: "6px 8px", background: "rgba(9,9,8,0.5)", border: "1px solid rgba(197,164,93,0.1)",
  borderRadius: 4, color: "#ece6d2", fontSize: 12, fontFamily: "inherit", outline: "none",
};

const btnSmall: React.CSSProperties = {
  display: "inline-flex", alignItems: "center", gap: 3,
  padding: "6px 10px", background: "rgba(197,164,93,0.08)", border: "1px solid rgba(197,164,93,0.15)",
  borderRadius: 4, color: "#c5a45d", fontSize: 12, cursor: "pointer", fontFamily: "inherit",
  minHeight: 28,
};

const btnSmallDanger: React.CSSProperties = {
  display: "inline-flex", alignItems: "center",
  padding: "4px 8px", background: "rgba(200,80,60,0.08)", border: "1px solid rgba(200,80,60,0.25)",
  borderRadius: 4, color: "rgba(200,80,60,0.8)", fontSize: 11, cursor: "pointer", fontFamily: "inherit",
};

const btnPrimary: React.CSSProperties = {
  display: "inline-flex", alignItems: "center", gap: 4,
  padding: "6px 14px", background: "rgba(197,164,93,0.1)", border: "1px solid rgba(197,164,93,0.2)",
  borderRadius: 4, color: "#c5a45d", fontSize: 12, cursor: "pointer", fontFamily: "inherit",
};
