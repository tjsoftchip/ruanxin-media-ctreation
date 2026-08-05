import { useState, useRef, useEffect, type CSSProperties } from "react";
import { Plus, Trash2, GripVertical, Sparkles, AudioLines, MessageSquare } from "lucide-react";
import type { StoredVideobookWorkspace, VideobookScene, VideobookAudioSource, VideobookUtterance, VideobookUtteranceKind } from "../../types/novel";

interface StepScenesProps {
  workspace: StoredVideobookWorkspace;
  onUpdate: (ws: Partial<StoredVideobookWorkspace>) => void;
}

export default function StepScenes({ workspace, onUpdate }: StepScenesProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editPrompt, setEditPrompt] = useState("");
  const [aiLoading, setAiLoading] = useState<string | null>(null);

  // Use ref to always have latest workspace in async functions (avoids stale closure)
  const wsRef = useRef(workspace);
  useEffect(() => { wsRef.current = workspace; }, [workspace]);

  function addScene() {
    const src = (workspace.defaultAudioSource || "tts") as VideobookAudioSource;
    const newScene: VideobookScene = {
      id: `scene-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      order: workspace.scenes.length,
      title: `场景 ${workspace.scenes.length + 1}`,
      scenePrompt: "",
      characterIds: [],
      imageStatus: "pending", imageUrl: null, imageSource: null,
      videoStatus: "pending", videoUrl: null,
      audioSource: src,
      audioStatus: src === "tts" ? "pending" : "skipped",
      audioUrl: null,
    };
    onUpdate({ scenes: [...workspace.scenes, newScene] });
  }

  function deleteScene(id: string) {
    const filtered = workspace.scenes.filter((s) => s.id !== id);
    filtered.forEach((s, i) => { s.order = i; });
    onUpdate({ scenes: filtered });
  }

  function startEdit(scene: VideobookScene) {
    setEditingId(scene.id);
    setEditTitle(scene.title);
    setEditPrompt(scene.scenePrompt);
  }

  function saveEdit(id: string) {
    const scenes = workspace.scenes.map((s) =>
      s.id === id ? { ...s, title: editTitle, scenePrompt: editPrompt } : s
    );
    onUpdate({ scenes });
    setEditingId(null);
  }

  function toggleCharacterEntry(sceneId: string, charId: string) {
    const scenes = workspace.scenes.map((s) => {
      if (s.id !== sceneId) return s;
      const entries = s.characterEntries || s.characterIds.map((cid) => ({ characterId: cid }));
      const exists = entries.find((e) => e.characterId === charId);
      return {
        ...s,
        characterEntries: exists
          ? entries.filter((e) => e.characterId !== charId)
          : [...entries, { characterId: charId }],
        characterIds: exists
          ? s.characterIds.filter((cid) => cid !== charId)
          : [...s.characterIds, charId],
      };
    });
    onUpdate({ scenes });
  }

  function setCostumeForChar(sceneId: string, charId: string, costumeId: string | undefined) {
    const scenes = workspace.scenes.map((s) => {
      if (s.id !== sceneId) return s;
      const entries = s.characterEntries || s.characterIds.map((cid) => ({ characterId: cid }));
      return {
        ...s,
        characterEntries: entries.map((e) =>
          e.characterId === charId ? { ...e, costumeId: costumeId || undefined } : e
        ),
      };
    });
    onUpdate({ scenes });
  }

  async function aiOptimize(sceneId: string, type: "describe" | "t2i" | "i2v") {
    const scene = wsRef.current.scenes.find((s) => s.id === sceneId);
    if (!scene) return;
    setAiLoading(`${sceneId}:${type}`);

    const endpointMap = {
      describe: `ai-describe`,
      t2i: `ai-t2i-prompt`,
      i2v: `ai-i2v-prompt`,
    };

    try {
      const res = await fetch(`/api/videobook/${wsRef.current.id}/scenes/${sceneId}/${endpointMap[type]}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error("AI 优化失败");
      const updated: VideobookScene = await res.json();
      onUpdate({
        scenes: wsRef.current.scenes.map((s) => s.id === sceneId ? updated : s),
      });
    } catch (e) {
      alert(e instanceof Error ? e.message : "AI 优化失败");
    } finally {
      setAiLoading(null);
    }
  }

  function makeUtteranceId(): string {
    return `utt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  }

  function addUtterance(sceneId: string, kind: VideobookUtteranceKind) {
    const scenes = workspace.scenes.map((s) => {
      if (s.id !== sceneId) return s;
      const newUtt: VideobookUtterance = {
        id: makeUtteranceId(),
        kind,
        text: "",
        emotion: "",
        audioStatus: "pending",
      };
      return { ...s, utterances: [...(s.utterances || []), newUtt] };
    });
    onUpdate({ scenes });
  }

  function updateUtterance(sceneId: string, uttId: string, patch: Partial<VideobookUtterance>) {
    const scenes = workspace.scenes.map((s) => {
      if (s.id !== sceneId) return s;
      return {
        ...s,
        utterances: (s.utterances || []).map((u) => u.id === uttId ? { ...u, ...patch } : u),
      };
    });
    onUpdate({ scenes });
  }

  function deleteUtterance(sceneId: string, uttId: string) {
    const scenes = workspace.scenes.map((s) => {
      if (s.id !== sceneId) return s;
      return { ...s, utterances: (s.utterances || []).filter((u) => u.id !== uttId) };
    });
    onUpdate({ scenes });
  }

  function sceneDuration(scene: VideobookScene): number {
    return (scene.utterances || [])
      .filter((u) => u.audioDuration !== undefined)
      .reduce((sum, u) => sum + (u.audioDuration || 0), 0);
  }

  async function aiGenerateScript(sceneId: string) {
    if (aiLoading) return;
    setAiLoading(`${sceneId}:script`);
    try {
      const res = await fetch(`/api/videobook/${wsRef.current.id}/scenes/${sceneId}/ai-script`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error("AI 台词生成失败");
      const data = await res.json();
      const utterances: VideobookUtterance[] = Array.isArray(data) ? data : (data.utterances || []);
      onUpdate({
        scenes: wsRef.current.scenes.map((s) => s.id === sceneId ? { ...s, utterances, audioStatus: "pending", audioUrl: null, audioDuration: undefined } : s),
      });
    } catch (e) {
      alert(e instanceof Error ? e.message : "AI 台词生成失败");
    } finally {
      setAiLoading(null);
    }
  }

  const labelMap: Record<string, string> = { describe: "优化描述", t2i: "生图提示词", i2v: "运动提示词" };
  const kindLabelMap: Record<VideobookUtteranceKind, string> = { dialogue: "台词", voiceover: "旁白", sfx: "音效" };
  const kindColorMap: Record<VideobookUtteranceKind, string> = { dialogue: "#4ade80", voiceover: "#c5a45d", sfx: "#60a5fa" };
  const smallBtnStyle: CSSProperties = {
    padding: "2px 8px", fontSize: 11, cursor: "pointer",
    border: "1px solid rgba(197,164,93,0.3)", color: "#c5a45d",
    background: "transparent", borderRadius: 4,
    display: "inline-flex", alignItems: "center", gap: 4,
  };

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <h3 className="videobook-section-title" style={{ margin: 0 }}>场景列表 ({workspace.scenes.length})</h3>
        <button type="button" className="videobook-btn-gold" style={{ padding: "6px 14px", fontSize: 12 }} onClick={addScene}>
          <Plus size={14} /> 添加场景
        </button>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {workspace.scenes.map((scene) => (
          <div key={scene.id} className="videobook-card" style={{
            borderColor: scene.isStale ? "#c06040" : "rgba(197,164,93,0.2)",
          }}>
            {editingId === scene.id ? (
              <div>
                <input value={editTitle} onChange={(e) => setEditTitle(e.target.value)}
                  className="videobook-input" placeholder="场景标题" />
                <textarea value={editPrompt} onChange={(e) => setEditPrompt(e.target.value)}
                  className="videobook-input" style={{ height: 80, resize: "vertical", marginTop: 6 }}
                  placeholder="场景描述 / Prompt" />
                <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                  <button type="button" className="videobook-btn-gold" style={{ padding: "4px 12px", fontSize: 12 }} onClick={() => saveEdit(scene.id)}>保存</button>
                  <button type="button" className="videobook-btn-outline" style={{ padding: "4px 12px", fontSize: 12 }} onClick={() => setEditingId(null)}>取消</button>
                </div>
              </div>
            ) : (
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <GripVertical size={14} className="videobook-icon-muted" />
                  <span style={{ color: "#c5a45d", fontWeight: 600, minWidth: 80 }}>#{scene.order + 1}</span>
                  <div style={{ flex: 1, cursor: "pointer" }} onClick={() => startEdit(scene)}>
                    <div style={{ color: "#f2ead5", fontWeight: 500 }}>
                      {scene.title}
                      {scene.isStale && <span style={{ color: "#c06040", fontSize: 10, marginLeft: 6 }}>[已过期]</span>}
                    </div>
                    <div className="videobook-text-secondary">{scene.scenePrompt.slice(0, 80)}{scene.scenePrompt.length > 80 ? "..." : ""}</div>
                  </div>
                  <button type="button" className="videobook-btn-danger" style={{ padding: 4, border: "none" }} onClick={() => deleteScene(scene.id)}>
                    <Trash2 size={12} />
                  </button>
                </div>

                {/* 角色分配 + 服饰选择 */}
                <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid rgba(197,164,93,0.12)" }}>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 4 }}>
                    {workspace.characters.map((char) => {
                      const entries = scene.characterEntries || scene.characterIds.map((cid) => ({ characterId: cid }));
                      const entry = entries.find((e) => e.characterId === char.id);
                      const isAssigned = !!entry;
                      return (
                        <div key={char.id} style={{
                          display: "flex", alignItems: "center", gap: 4,
                          padding: "2px 6px", borderRadius: 4, fontSize: 11,
                          background: isAssigned ? "rgba(74,222,128,0.1)" : "transparent",
                          border: isAssigned ? "1px solid rgba(74,222,128,0.4)" : "1px solid rgba(197,164,93,0.2)",
                          cursor: "pointer",
                        }} onClick={() => toggleCharacterEntry(scene.id, char.id)}>
                          <span style={{ color: isAssigned ? "#4ade80" : "#7a7360" }}>
                            {char.name}
                          </span>
                          {isAssigned && char.costumes && char.costumes.length > 0 && (
                            <select value={(entry as { characterId: string; costumeId?: string })?.costumeId || ""} onChange={(e) => {
                              e.stopPropagation();
                              setCostumeForChar(scene.id, char.id, e.target.value || undefined);
                            }}
                              style={{
                                background: "transparent", color: "#c5a45d", border: "none",
                                fontSize: 10, cursor: "pointer", padding: 0,
                              }}
                              onClick={(e) => e.stopPropagation()}>
                              <option value="">默认</option>
                              {char.costumes.map((co) => (
                                <option key={co.id} value={co.id}>{co.name}</option>
                              ))}
                            </select>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  {workspace.characters.length === 0 && (
                    <div className="videobook-text-muted">暂无可选角色，请先在"角色"步骤添加角色</div>
                  )}
                </div>

                {/* 台词编辑器 */}
                <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid rgba(197,164,93,0.12)" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 4, flexWrap: "wrap" }}>
                    <span style={{ color: "#f2ead5", fontSize: 11, fontWeight: 500, display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <MessageSquare size={11} color="#c5a45d" /> 台词 ({(scene.utterances || []).length})
                    </span>
                    <button type="button"
                      onClick={() => void aiGenerateScript(scene.id)}
                      disabled={aiLoading !== null}
                      style={{ ...smallBtnStyle, opacity: aiLoading !== null ? 0.5 : 1 }}>
                      <Sparkles size={10} />
                      {aiLoading === `${scene.id}:script` ? "..." : "AI生成"}
                    </button>
                    <span style={{ flex: 1 }} />
                    <button type="button" style={smallBtnStyle} onClick={() => addUtterance(scene.id, "dialogue")}>
                      <MessageSquare size={10} /> +台词
                    </button>
                    <button type="button" style={smallBtnStyle} onClick={() => addUtterance(scene.id, "voiceover")}>
                      <AudioLines size={10} /> +旁白
                    </button>
                    <button type="button" style={smallBtnStyle} onClick={() => addUtterance(scene.id, "sfx")}>
                      <Plus size={10} /> +音效
                    </button>
                  </div>

                  {(scene.utterances || []).map((utt) => (
                    <div key={utt.id} style={{ display: "flex", alignItems: "center", gap: 4, marginTop: 4 }}>
                      <span style={{
                        fontSize: 10, padding: "1px 5px", borderRadius: 3, whiteSpace: "nowrap",
                        color: kindColorMap[utt.kind],
                        border: `1px solid ${kindColorMap[utt.kind]}`,
                        background: `${kindColorMap[utt.kind]}1a`,
                      }}>
                        {kindLabelMap[utt.kind]}
                      </span>
                      {utt.kind === "sfx" ? (
                        <input
                          value={utt.description || ""}
                          onChange={(e) => updateUtterance(scene.id, utt.id, { description: e.target.value })}
                          className="videobook-input"
                          style={{ flex: 1, fontSize: 11, padding: "3px 6px" }}
                          placeholder="音效描述" />
                      ) : (
                        <>
                          <select
                            value={utt.characterId || ""}
                            onChange={(e) => updateUtterance(scene.id, utt.id, { characterId: e.target.value || undefined })}
                            className="videobook-input"
                            style={{ width: 96, fontSize: 11, padding: "3px 6px", cursor: "pointer" }}>
                            <option value="">{utt.kind === "voiceover" ? "旁白" : "角色"}</option>
                            {workspace.characters.map((ch) => (
                              <option key={ch.id} value={ch.id}>{ch.name}</option>
                            ))}
                          </select>
                          <input
                            value={utt.text || ""}
                            onChange={(e) => updateUtterance(scene.id, utt.id, { text: e.target.value })}
                            className="videobook-input"
                            style={{ flex: 1, fontSize: 11, padding: "3px 6px" }}
                            placeholder={utt.kind === "dialogue" ? "台词内容" : "旁白内容"} />
                          <input
                            value={utt.emotion || ""}
                            onChange={(e) => updateUtterance(scene.id, utt.id, { emotion: e.target.value })}
                            className="videobook-input"
                            style={{ width: 72, fontSize: 11, padding: "3px 6px" }}
                            placeholder="情感" />
                        </>
                      )}
                      <button type="button"
                        onClick={() => deleteUtterance(scene.id, utt.id)}
                        style={{ padding: 2, border: "none", cursor: "pointer", background: "transparent", color: "#ef4444", display: "inline-flex" }}>
                        <Trash2 size={11} />
                      </button>
                    </div>
                  ))}
                  {(scene.utterances || []).length === 0 && (
                    <div className="videobook-text-muted" style={{ fontSize: 10 }}>暂无台词，可点击右上角按钮添加</div>
                  )}
                  <div className="videobook-text-muted" style={{ fontSize: 10, marginTop: 4 }}>
                    预估台词时长: {sceneDuration(scene).toFixed(1)}s
                  </div>
                </div>

                {/* AI 操作按钮 */}
                <div style={{ display: "flex", gap: 4, marginTop: 6 }}>
                  {(["describe", "t2i", "i2v"] as const).map((type) => (
                    <button key={type} type="button"
                      onClick={() => void aiOptimize(scene.id, type)}
                      disabled={aiLoading === `${scene.id}:${type}`}
                      className="videobook-btn-ghost-sm"
                      style={{ opacity: aiLoading === `${scene.id}:${type}` ? 0.5 : 1 }}>
                      <Sparkles size={10} />
                      {aiLoading === `${scene.id}:${type}` ? "..." : labelMap[type]}
                    </button>
                  ))}
                </div>

                {/* 显示已生成的提示词 */}
                {(scene.imagePrompt || scene.videoPrompt) && (
                  <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid rgba(197,164,93,0.12)" }}>
                    {scene.imagePrompt && (
                      <div style={{ marginBottom: 6 }}>
                        <span style={{ color: "#c5a45d", fontSize: 10, fontWeight: 500 }}>生图提示词</span>
                        <div style={{ color: "#a09880", fontSize: 10, lineHeight: 1.4, marginTop: 2, whiteSpace: "pre-wrap", wordBreak: "break-all" }}>
                          {scene.imagePrompt}
                        </div>
                      </div>
                    )}
                    {scene.videoPrompt && (
                      <div>
                        <span style={{ color: "#c5a45d", fontSize: 10, fontWeight: 500 }}>运动提示词</span>
                        <div style={{ color: "#a09880", fontSize: 10, lineHeight: 1.4, marginTop: 2, whiteSpace: "pre-wrap", wordBreak: "break-all" }}>
                          {scene.videoPrompt}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
