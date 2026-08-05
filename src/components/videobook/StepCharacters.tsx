import { useState } from "react";
import { User, Plus, Trash2, Loader2, Sparkles, X, RefreshCw } from "lucide-react";
import type { StoredVideobookWorkspace, VideobookCharacter, VideobookCostume } from "../../types/novel";
import { resolveImageSrc, openImageInNewTab } from "./utils";

interface StepCharactersProps {
  workspace: StoredVideobookWorkspace;
  onUpdate: (ws: Partial<StoredVideobookWorkspace>) => void;
}

export default function StepCharacters({ workspace, onUpdate }: StepCharactersProps) {
  const [batchLoading, setBatchLoading] = useState(false);
  const [editingChar, setEditingChar] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editVisual, setEditVisual] = useState("");

  const [costumeCharId, setCostumeCharId] = useState<string | null>(null);
  const [costumeName, setCostumeName] = useState("");
  const [costumePrompt, setCostumePrompt] = useState("");

  const [genCharId, setGenCharId] = useState<string | null>(null);

  async function handleBatchGenerate() {
    setBatchLoading(true);
    try {
      const res = await fetch(`/api/videobook/${workspace.id}/batch-generate-character-images`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error("生成失败");
      const data = await res.json();
      if (Array.isArray(data.characters)) {
        onUpdate({ characters: data.characters });
      }
      window.alert(`定妆照生成完成！成功: ${data.success}/${data.total}`);
    } catch (e) {
      alert(e instanceof Error ? e.message : "生成失败");
    } finally {
      setBatchLoading(false);
    }
  }

  async function handleGenerateSingle(char: VideobookCharacter, regenerate: boolean) {
    setGenCharId(char.id);
    try {
      const res = await fetch(`/api/videobook/${workspace.id}/characters/${char.id}/image`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ regenerate }),
      });
      if (!res.ok) throw new Error("生成失败");
      const updated = await res.json();
      onUpdate({
        characters: workspace.characters.map((c) => c.id === char.id ? { ...c, ...updated } : c),
      });
    } catch (e) {
      alert(e instanceof Error ? e.message : "生成失败");
    } finally {
      setGenCharId(null);
    }
  }

  function startAddChar() {
    setEditingChar("new");
    setEditName("");
    setEditDesc("");
    setEditVisual("");
  }

  function startEditChar(char: VideobookCharacter) {
    setEditingChar(char.id);
    setEditName(char.name);
    setEditDesc(char.description || "");
    setEditVisual(char.visualHint || "");
  }

  function saveChar() {
    if (!editName.trim()) return;
    const newChar: VideobookCharacter = {
      id: editingChar === "new"
        ? `char-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
        : editingChar!,
      name: editName.trim(),
      description: editDesc.trim(),
      visualHint: editVisual.trim(),
      imagePrompt: "",
      imageUrl: undefined,
      costumes: editingChar !== "new" ? (workspace.characters.find((c) => c.id === editingChar)?.costumes || []) : [],
    };
    onUpdate({
      characters: editingChar === "new"
        ? [...workspace.characters, newChar]
        : workspace.characters.map((c) => c.id === editingChar ? newChar : c),
    });
    setEditingChar(null);
  }

  function deleteChar(charId: string) {
    onUpdate({ characters: workspace.characters.filter((c) => c.id !== charId) });
  }

  function startAddCostume(charId: string) {
    setCostumeCharId(costumeCharId === charId ? null : charId);
    setCostumeName("");
    setCostumePrompt("");
  }

  function addCostume() {
    if (!costumeName.trim() || !costumePrompt.trim() || !costumeCharId) return;
    const co: VideobookCostume = {
      id: `cost-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name: costumeName.trim(),
      description: costumePrompt.trim(),
      imageStatus: "prompt_ready",
    };
    onUpdate({
      characters: workspace.characters.map((c) =>
        c.id === costumeCharId ? { ...c, costumes: [...(c.costumes || []), co] } : c
      ),
    });
    setCostumeName("");
    setCostumePrompt("");
  }

  function deleteCostume(charId: string, costumeId: string) {
    onUpdate({
      characters: workspace.characters.map((c) =>
        c.id === charId ? { ...c, costumes: (c.costumes || []).filter((co) => co.id !== costumeId) } : c
      ),
    });
  }

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <h3 className="videobook-section-title" style={{ margin: 0 }}>
          <User size={16} />角色管理 ({workspace.characters.length})
        </h3>
        <button type="button" className="videobook-btn-gold" style={{ padding: "6px 14px", fontSize: 12 }} onClick={handleBatchGenerate} disabled={batchLoading}>
          <Sparkles size={14} /> {batchLoading ? "生成中..." : "批量生成定妆照"}
        </button>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {editingChar && (
          <div className="videobook-card" style={{ marginBottom: 12 }}>
            <h4 style={{ color: "#c5a45d", margin: "0 0 8px 0" }}>{editingChar === "new" ? "添加角色" : `编辑: ${editName}`}</h4>
            <input value={editName} onChange={(e) => setEditName(e.target.value)} className="videobook-input" placeholder="角色名称" />
            <textarea value={editDesc} onChange={(e) => setEditDesc(e.target.value)} className="videobook-input" style={{ height: 60, resize: "vertical", marginTop: 6 }} placeholder="角色描述" />
            <textarea value={editVisual} onChange={(e) => setEditVisual(e.target.value)} className="videobook-input" style={{ height: 60, resize: "vertical", marginTop: 6 }} placeholder="视觉特征（用于定妆照生成）" />
            <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
              <button type="button" className="videobook-btn-gold" style={{ padding: "4px 12px", fontSize: 12 }} onClick={saveChar}>{editingChar === "new" ? "添加" : "保存"}</button>
              <button type="button" className="videobook-btn-outline" style={{ padding: "4px 12px", fontSize: 12 }} onClick={() => setEditingChar(null)}>取消</button>
            </div>
          </div>
        )}
        {workspace.characters.map((char) => {
          const imgSrc = resolveImageSrc(char.imageUrl);
          const hasImage = !!imgSrc;
          const isGen = genCharId === char.id;
          return (
            <div key={char.id} className="videobook-card">
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <div style={{ width: 48, height: 48, borderRadius: 6, overflow: "hidden", background: "rgba(9,9,8,0.76)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  {imgSrc ? (
                    <img src={imgSrc} alt={char.name} style={{ width: "100%", height: "100%", objectFit: "cover", cursor: "pointer" }}
                      onClick={() => openImageInNewTab(imgSrc)} />
                  ) : char.imagePrompt ? (
                    <span style={{ color: "#7a7360", fontSize: 10, textAlign: "center", padding: 2 }}>
                      <span style={{ color: "#c5a45d", display: "block" }}>提示词</span>
                      待生成
                    </span>
                  ) : (
                    <User size={20} className="videobook-icon-muted" />
                  )}
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ color: "#c5a45d", fontWeight: 600 }}>{char.name}</div>
                  <div className="videobook-text-secondary">{char.description}</div>
                  <div className="videobook-text-muted" style={{ marginTop: 2 }}>视觉: {char.visualHint || "未设置"}</div>
                  {char.imagePrompt && (
                    <div className="videobook-text-muted" style={{ marginTop: 2, fontSize: 10, maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={char.imagePrompt}>
                      生图提示词: {char.imagePrompt.slice(0, 50)}{char.imagePrompt.length > 50 ? "..." : ""}
                    </div>
                  )}
                   {char.imageStatus === "error" && char.imageError && (
                    <div className="videobook-text-muted" style={{ marginTop: 2, fontSize: 9, color: "#f85555" }} title={char.imageError}>{char.imageError.slice(0, 60)}</div>
                  )}
                </div>
                <div style={{ borderLeft: "1px solid rgba(197,164,93,0.12)", paddingLeft: 8 }}>
                  {hasImage && (
                    <button
                      type="button"
                      className="videobook-btn-ghost-sm"
                      style={{ fontSize: 10, padding: "2px 6px", marginBottom: 4, width: "100%" }}
                      onClick={() => handleGenerateSingle(char, true)}
                      disabled={isGen}
                      title="重新生成定妆照"
                    >
                      {isGen ? <Loader2 size={10} className="spin" /> : <RefreshCw size={10} />}
                      {isGen ? "重生成..." : "重新生成"}
                    </button>
                  )}
                  {!hasImage && (
                    <button
                      type="button"
                      className="videobook-btn-ghost-sm"
                      style={{ fontSize: 10, padding: "2px 6px", marginBottom: 4, width: "100%" }}
                      onClick={() => handleGenerateSingle(char, false)}
                      disabled={isGen}
                      title={char.imagePrompt ? "生成定妆照" : "生成定妆照"}
                    >
                      {isGen ? <Loader2 size={10} className="spin" /> : <Sparkles size={10} />}
                      {isGen ? "生成中..." : "生成"}
                    </button>
                  )}
                  <div style={{ display: "flex", gap: 4, marginBottom: 4 }}>
                    <button type="button" className="videobook-btn-ghost-sm" style={{ fontSize: 10 }} onClick={() => startAddCostume(char.id)}>
                      + 服饰
                    </button>
                  </div>
                  {costumeCharId === char.id && (
                    <div style={{ display: "flex", gap: 4, marginBottom: 4 }}>
                      <input value={costumeName} onChange={(e) => setCostumeName(e.target.value)} className="videobook-input" style={{ width: 80, padding: "2px 6px", fontSize: 10 }} placeholder="服饰名" />
                      <input value={costumePrompt} onChange={(e) => setCostumePrompt(e.target.value)} className="videobook-input" style={{ width: 120, padding: "2px 6px", fontSize: 10 }} placeholder="视觉提示词" />
                      <button type="button" className="videobook-btn-gold" style={{ padding: "2px 6px", fontSize: 10 }} onClick={addCostume}>添加</button>
                    </div>
                  )}
                  {char.costumes && char.costumes.length > 0 && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                      {char.costumes.map((co) => (
                        <div key={co.id} style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10 }}>
                          <span className="videobook-text-secondary">{co.name}</span>
                          {co.referenceImage && (
                            <span className="videobook-text-muted" style={{ fontSize: 9, maxWidth: 120, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={co.referenceImage}>
                              (有提示词)
                            </span>
                          )}
                          <button type="button" className="videobook-btn-danger" style={{ padding: 0, border: "none", fontSize: 10 }}
                            onClick={() => deleteCostume(char.id, co.id)}><X size={10} /></button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div style={{ display: "flex", gap: 4 }}>
                  <button type="button" className="videobook-btn-ghost-sm" onClick={() => startEditChar(char)}>编辑</button>
                  <button type="button" className="videobook-btn-danger" style={{ padding: "4px 10px" }} onClick={() => { if (confirm("确定删除？")) deleteChar(char.id); }}>删除</button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div style={{ marginTop: 12 }}>
        <button type="button" className="videobook-btn-ghost" style={{ padding: "6px 14px", fontSize: 12 }} onClick={() => startAddChar()}>
          <Plus size={14} /> 添加角色
        </button>
      </div>
    </div>
  );
}
