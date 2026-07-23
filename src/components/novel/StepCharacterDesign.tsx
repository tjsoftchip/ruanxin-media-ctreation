import { useState, useCallback } from "react";
import { Users, Plus, Trash2, Image as ImageIcon, Loader2, Sparkles, Save, X } from "lucide-react";
import type { NovelProject, NovelCharacter, NovelCostume } from "../../types/novel";
import { callLLM } from "./aiService";

interface StepCharacterDesignProps {
  project: NovelProject;
  onUpdate: (updates: Partial<NovelProject>) => void;
  apiKey: string;
}

function createCostume(name: string, description: string): NovelCostume {
  return {
    id: `costume-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    description,
  };
}

export default function StepCharacterDesign({ project, onUpdate, apiKey }: StepCharacterDesignProps) {
  const chars = project.characters ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(chars[0]?.id ?? null);
  const [newCostumeName, setNewCostumeName] = useState("");
  const [newCostumeDesc, setNewCostumeDesc] = useState("");
  const [showAddCostume, setShowAddCostume] = useState(false);
  const [genCostumeId, setGenCostumeId] = useState<string | null>(null);
  const [genCharId, setGenCharId] = useState<string | null>(null);

  const selected = chars.find((c) => c.id === selectedId) ?? null;

  const updateChar = useCallback(
    (charId: string, updates: Partial<NovelCharacter>) => {
      const newChars = chars.map((c) => (c.id === charId ? { ...c, ...updates } : c));
      onUpdate({ characters: newChars });
    },
    [chars, onUpdate]
  );

  const handleAddCostume = useCallback(() => {
    if (!selectedId || !newCostumeName.trim() || !newCostumeDesc.trim()) return;
    const char = chars.find((c) => c.id === selectedId);
    if (!char) return;
    const costume = createCostume(newCostumeName.trim(), newCostumeDesc.trim());
    const costumes = [...(char.costumes ?? []), costume];
    updateChar(selectedId, { costumes });
    setNewCostumeName("");
    setNewCostumeDesc("");
    setShowAddCostume(false);
  }, [selectedId, newCostumeName, newCostumeDesc, chars, updateChar]);

  const handleDeleteCostume = useCallback(
    (costumeId: string) => {
      if (!selectedId) return;
      const char = chars.find((c) => c.id === selectedId);
      if (!char) return;
      const costumes = (char.costumes ?? []).filter((c) => c.id !== costumeId);
      updateChar(selectedId, { costumes });
    },
    [selectedId, chars, updateChar]
  );

  const handleGenCharImage = useCallback(async () => {
    if (!selected) return;
    setGenCharId(selected.id);
    const prompt = `Character design: ${selected.name}. ${selected.appearance || ""} ${selected.distinctiveFeatures || ""}. Full body portrait, front view, clean background, concept art style.`;
    const res = await callLLM([
      { role: "system", content: "You are an image prompt generator. Output only the English prompt text." },
      { role: "user", content: `Generate a T2I image prompt for character "${selected.name}": ${prompt}` },
    ], { apiKey });
    if (res.content) {
      updateChar(selected.id, {
        referenceImage: `prompt:${res.content.trim()}`,
        imageStatus: "ready",
      });
    }
    setGenCharId(null);
  }, [selected, apiKey, updateChar]);

  const handleGenCostumeImage = useCallback(
    async (costume: NovelCostume) => {
      if (!selected) return;
      setGenCostumeId(costume.id);
      const prompt = `Character "${selected.name}" wearing ${costume.name}: ${costume.description}. ${selected.appearance || ""}. Full body portrait, front view, clean background, concept art style.`;
      const res = await callLLM([
        { role: "system", content: "You are an image prompt generator. Output only the English prompt text." },
        { role: "user", content: `Generate a T2I image prompt for this costume: ${prompt}` },
      ], { apiKey });
      if (res.content) {
        const costumes = (selected.costumes ?? []).map((c) =>
          c.id === costume.id ? { ...c, referenceImage: `prompt:${res.content.trim()}`, imageStatus: "ready" as const } : c
        );
        updateChar(selected.id, { costumes });
      }
      setGenCostumeId(null);
    },
    [selected, apiKey, updateChar]
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      {/* Sub-header */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 16, flexShrink: 0 }}>
        <Users size={18} color="#c5a45d" />
        <h3 style={{ color: "#c5a45d", margin: 0, fontSize: 15, fontWeight: 600 }}>角色定妆与服饰设计</h3>
        <span style={{ color: "rgba(197,164,93,0.4)", fontSize: 12, marginLeft: 4 }}>
          为角色设计视觉形象和多样服饰
        </span>
      </div>

      {chars.length === 0 ? (
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: "rgba(197,164,93,0.3)" }}>
          请先在「角色创建」步骤中添加角色
        </div>
      ) : (
        <div style={{ display: "flex", flex: 1, minHeight: 0, gap: 16 }}>
          {/* Character List */}
          <div style={{ width: 200, minWidth: 200, overflowY: "auto", borderRight: "1px solid rgba(197,164,93,0.1)", paddingRight: 12 }}>
            {chars.map((c) => (
              <button
                key={c.id}
                onClick={() => setSelectedId(c.id)}
                style={{
                  display: "flex", alignItems: "center", gap: 8, width: "100%",
                  padding: "8px 10px",
                  border: "none", borderRadius: 6,
                  background: selectedId === c.id ? "rgba(197,164,93,0.12)" : "transparent",
                  color: selectedId === c.id ? "#c5a45d" : "rgba(236,230,210,0.55)",
                  fontSize: 13, cursor: "pointer", textAlign: "left",
                  fontFamily: "inherit", marginBottom: 2,
                }}
              >
                <span style={{
                  width: 24, height: 24, borderRadius: 12, background: "rgba(197,164,93,0.15)",
                  display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, flexShrink: 0,
                  color: (c.costumes?.length ?? 0) > 0 ? "#c5a45d" : "rgba(197,164,93,0.4)",
                }}>
                  {(c.costumes?.length ?? 0) > 0 ? (c.costumes?.length) : "0"}
                </span>
                <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis" }}>{c.name}</span>
              </button>
            ))}
          </div>

          {/* Selected Character Detail */}
          <div style={{ flex: 1, overflowY: "auto" }}>
            {selected && (
              <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                {/* Character Info */}
                <div style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
                  <div style={{ flex: 1 }}>
                    <h4 style={{ color: "#f2ead5", margin: 0, fontSize: 16 }}>{selected.name}</h4>
                    <div style={{ color: "rgba(197,164,93,0.5)", fontSize: 12, marginTop: 4 }}>
                      {selected.role} · {selected.gender} · {selected.age}
                    </div>
                  </div>
                </div>

                {/* Reference Image */}
                <div style={{ background: "rgba(9,9,8,0.4)", borderRadius: 8, padding: 12, border: "1px solid rgba(197,164,93,0.08)" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                    <span style={{ color: "#c5a45d", fontSize: 13, fontWeight: 600 }}>定妆照</span>
                    <button
                      onClick={handleGenCharImage}
                      disabled={genCharId === selected.id}
                      style={{
                        display: "inline-flex", alignItems: "center", gap: 4,
                        padding: "4px 10px", background: genCharId === selected.id ? "rgba(197,164,93,0.2)" : "rgba(197,164,93,0.1)",
                        border: "1px solid rgba(197,164,93,0.2)", borderRadius: 4,
                        color: "#c5a45d", fontSize: 11, cursor: "pointer", fontFamily: "inherit",
                      }}
                    >
                      {genCharId === selected.id ? <Loader2 size={11} className="spin" /> : <Sparkles size={11} />}
                      {genCharId === selected.id ? "生成中..." : "AI 生成提示词"}
                    </button>
                  </div>
                  {selected.referenceImage ? (
                    <div style={{ fontSize: 12, color: "rgba(236,230,210,0.6)", lineHeight: 1.6 }}>
                      {selected.referenceImage.startsWith("prompt:") ? (
                        <span style={{ color: "rgba(197,164,93,0.4)" }}>
                          Prompt: {selected.referenceImage.slice(7)}
                        </span>
                      ) : (
                        <ImageIcon size={48} color="rgba(197,164,93,0.3)" />
                      )}
                    </div>
                  ) : (
                    <div style={{ fontSize: 12, color: "rgba(197,164,93,0.3)", fontStyle: "italic" }}>
                      尚未生成定妆照。点击上方按钮生成视觉提示词，随后可在漫剧工作区中生成实际图像。
                    </div>
                  )}
                </div>

                {/* Appearance */}
                <div style={{ background: "rgba(9,9,8,0.4)", borderRadius: 8, padding: 12, border: "1px solid rgba(197,164,93,0.08)" }}>
                  <span style={{ color: "#c5a45d", fontSize: 13, fontWeight: 600 }}>外观描述</span>
                  <p style={{ fontSize: 12, color: "rgba(236,230,210,0.6)", lineHeight: 1.6, margin: "8px 0 0" }}>
                    {selected.appearance || "暂无描述"}
                  </p>
                  {selected.distinctiveFeatures && (
                    <p style={{ fontSize: 12, color: "rgba(197,164,93,0.4)", lineHeight: 1.6, margin: "4px 0 0" }}>
                      标志特征: {selected.distinctiveFeatures}
                    </p>
                  )}
                </div>

                {/* Costume Management */}
                <div style={{ background: "rgba(9,9,8,0.4)", borderRadius: 8, padding: 12, border: "1px solid rgba(197,164,93,0.08)" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                    <span style={{ color: "#c5a45d", fontSize: 13, fontWeight: 600 }}>服饰管理</span>
                    <button
                      onClick={() => setShowAddCostume(true)}
                      style={{
                        display: "inline-flex", alignItems: "center", gap: 4,
                        padding: "4px 10px", background: "rgba(197,164,93,0.1)",
                        border: "1px solid rgba(197,164,93,0.2)", borderRadius: 4,
                        color: "#c5a45d", fontSize: 11, cursor: "pointer", fontFamily: "inherit",
                      }}
                    >
                      <Plus size={11} />添加服饰
                    </button>
                  </div>

                  {/* Add Costume Form */}
                  {showAddCostume && (
                    <div style={{
                      background: "rgba(197,164,93,0.04)", borderRadius: 6, padding: 10,
                      border: "1px solid rgba(197,164,93,0.12)", marginBottom: 8,
                    }}>
                      <input
                        value={newCostumeName}
                        onChange={(e) => setNewCostumeName(e.target.value)}
                        placeholder="服饰名称（如：战斗服、礼服）"
                        style={{
                          width: "100%", padding: "6px 8px", marginBottom: 6,
                          background: "rgba(9,9,8,0.5)", border: "1px solid rgba(197,164,93,0.1)",
                          borderRadius: 4, color: "#ece6d2", fontSize: 12, fontFamily: "inherit",
                        }}
                      />
                      <textarea
                        value={newCostumeDesc}
                        onChange={(e) => setNewCostumeDesc(e.target.value)}
                        placeholder="服饰详细描述（颜色、款式、材质等）"
                        rows={2}
                        style={{
                          width: "100%", padding: "6px 8px", marginBottom: 6,
                          background: "rgba(9,9,8,0.5)", border: "1px solid rgba(197,164,93,0.1)",
                          borderRadius: 4, color: "#ece6d2", fontSize: 12, fontFamily: "inherit",
                          resize: "vertical",
                        }}
                      />
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          onClick={handleAddCostume}
                          disabled={!newCostumeName.trim() || !newCostumeDesc.trim()}
                          style={{
                            padding: "4px 12px", background: "#c5a45d", color: "#080807",
                            border: "none", borderRadius: 4, fontSize: 11, cursor: "pointer", fontFamily: "inherit",
                          }}
                        >
                          <Save size={10} style={{ marginRight: 4 }} />保存
                        </button>
                        <button
                          onClick={() => { setShowAddCostume(false); setNewCostumeName(""); setNewCostumeDesc(""); }}
                          style={{
                            padding: "4px 12px", background: "transparent", color: "rgba(197,164,93,0.5)",
                            border: "1px solid rgba(197,164,93,0.15)", borderRadius: 4, fontSize: 11, cursor: "pointer", fontFamily: "inherit",
                          }}
                        >
                          <X size={10} style={{ marginRight: 4 }} />取消
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Costume List */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {(selected.costumes ?? []).length === 0 && !showAddCostume && (
                      <div style={{ fontSize: 12, color: "rgba(197,164,93,0.3)", fontStyle: "italic" }}>
                        暂无服饰，点击「添加服饰」为角色设计多套装扮
                      </div>
                    )}
                    {(selected.costumes ?? []).map((costume) => (
                      <div key={costume.id} style={{
                        display: "flex", flexDirection: "column", gap: 6,
                        background: "rgba(197,164,93,0.03)", borderRadius: 6, padding: 10,
                        border: "1px solid rgba(197,164,93,0.08)",
                      }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                          <span style={{ color: "#f2ead5", fontSize: 13, fontWeight: 500 }}>{costume.name}</span>
                          <div style={{ display: "flex", gap: 4 }}>
                            <button
                              onClick={() => handleGenCostumeImage(costume)}
                              disabled={genCostumeId === costume.id}
                              style={{
                                display: "inline-flex", alignItems: "center", gap: 3,
                                padding: "3px 8px", background: "rgba(197,164,93,0.08)",
                                border: "1px solid rgba(197,164,93,0.15)", borderRadius: 3,
                                color: "#c5a45d", fontSize: 10, cursor: "pointer", fontFamily: "inherit",
                              }}
                            >
                              {genCostumeId === costume.id ? <Loader2 size={9} className="spin" /> : <Sparkles size={9} />}
                              {genCostumeId === costume.id ? "..." : "生成提示词"}
                            </button>
                            <button
                              onClick={() => handleDeleteCostume(costume.id)}
                              style={{
                                display: "inline-flex", alignItems: "center", gap: 3,
                                padding: "3px 8px", background: "transparent",
                                border: "1px solid rgba(200,80,60,0.2)", borderRadius: 3,
                                color: "rgba(200,80,60,0.6)", fontSize: 10, cursor: "pointer", fontFamily: "inherit",
                              }}
                            >
                              <Trash2 size={9} />删除
                            </button>
                          </div>
                        </div>
                        <div style={{ fontSize: 12, color: "rgba(236,230,210,0.5)", lineHeight: 1.5 }}>
                          {costume.description}
                        </div>
                        {costume.referenceImage && (
                          <div style={{ fontSize: 11, color: "rgba(197,164,93,0.35)", lineHeight: 1.4 }}>
                            {costume.referenceImage.startsWith("prompt:")
                              ? <span>Prompt: {costume.referenceImage.slice(7)}</span>
                              : <ImageIcon size={24} color="rgba(197,164,93,0.2)" />
                            }
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
