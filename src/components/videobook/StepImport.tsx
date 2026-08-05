import { useState, useEffect } from "react";
import { Upload, FileText, BookOpen, Loader2 } from "lucide-react";
import type { StoredVideobookWorkspace } from "../../types/novel";

interface NovelSummary {
  id: string;
  name: string;
  chapterCount?: number;
  characterCount?: number;
}

interface StepImportProps {
  workspace: StoredVideobookWorkspace;
  onUpdate: (ws: Partial<StoredVideobookWorkspace>) => void;
  onNext: () => void;
}

export default function StepImport({ workspace, onUpdate, onNext }: StepImportProps) {
  const [text, setText] = useState("");
  const [importing, setImporting] = useState(false);
  const [novelList, setNovelList] = useState<NovelSummary[]>([]);
  const [selectedNovelId, setSelectedNovelId] = useState("");

  useEffect(() => {
    fetch("/api/workspaces")
      .then((r) => r.json())
      .then((data: { workspaces?: Array<{ id: string; name: string; type: string; chapterCount?: number; characterCount?: number }> }) => {
        const novels = (data.workspaces ?? [])
          .filter((w) => w.type === "novel")
          .map((w) => ({ id: w.id, name: w.name, chapterCount: w.chapterCount, characterCount: w.characterCount }));
        setNovelList(novels);
        if (novels.length > 0) setSelectedNovelId(novels[0].id);
      })
      .catch(() => {});
  }, []);

  async function handleTextImport() {
    if (!text.trim()) return;
    setImporting(true);
    try {
      const res = await fetch(`/api/videobook/${workspace.id}/import-text`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (!res.ok) throw new Error("导入失败");
      const ws: StoredVideobookWorkspace = await res.json();
      onUpdate({ scenes: ws.scenes });
      onNext();
    } catch (e) {
      alert(e instanceof Error ? e.message : "导入失败");
    } finally {
      setImporting(false);
    }
  }

  async function handleNovelImport() {
    if (!selectedNovelId) return;
    setImporting(true);
    try {
      const res = await fetch(`/api/videobook/${workspace.id}/import-novel`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ novelId: selectedNovelId }),
      });
      if (!res.ok) throw new Error("导入失败");
      const ws: StoredVideobookWorkspace = await res.json();
      onUpdate({ scenes: ws.scenes, characters: ws.characters, episodes: ws.episodes });
      onNext();
    } catch (e) {
      alert(e instanceof Error ? e.message : "导入失败");
    } finally {
      setImporting(false);
    }
  }

  return (
    <div>
      <h3 className="videobook-section-title">选择来源</h3>
      <div style={{ display: "flex", gap: 16, marginBottom: 16 }}>
        <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 10, padding: 20, border: "1px solid rgba(197,164,93,0.2)", borderRadius: 8, background: "rgba(9,9,8,0.4)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#c5a45d", fontSize: 14 }}>
            <BookOpen size={20} />
            <span>从小说导入</span>
          </div>
          <small style={{ color: "#7a7360", fontSize: 12 }}>从已有的小说工作区导入角色和章节</small>
          {novelList.length === 0 ? (
            <span style={{ color: "rgba(197,164,93,0.4)", fontSize: 12 }}>暂无小说工作区</span>
          ) : (
            <>
              <select
                value={selectedNovelId}
                onChange={(e) => setSelectedNovelId(e.target.value)}
                style={{
                  width: "100%",
                  padding: "8px 10px",
                  background: "rgba(9,9,8,0.6)",
                  border: "1px solid rgba(197,164,93,0.15)",
                  borderRadius: 4,
                  color: "#ece6d2",
                  fontSize: 13,
                  fontFamily: "inherit",
                  outline: "none",
                  cursor: "pointer",
                }}
              >
                {novelList.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}{n.chapterCount ? ` (${n.chapterCount} 章)` : ""}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="videobook-btn-gold"
                onClick={handleNovelImport}
                disabled={importing || !selectedNovelId}
                style={{ marginTop: 4 }}
              >
                {importing ? <Loader2 size={14} className="spin" /> : <BookOpen size={14} />}
                {importing ? " 导入中..." : " 导入小说"}
              </button>
            </>
          )}
        </div>
        <button type="button" className="videobook-card" style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 8, padding: 24, cursor: "pointer", fontSize: 14, color: "#c5a45d", borderColor: "rgba(197,164,93,0.3)" }} onClick={() => { if (workspace.scenes.length > 0) onNext(); }} disabled={importing}>
          <Upload size={24} />
          <span>已有场景</span>
          <small style={{ color: "#7a7360", fontSize: 12 }}>已有 {workspace.scenes.length} 个场景，直接继续</small>
        </button>
      </div>
      <div style={{ marginBottom: 8 }}>
        <label style={{ color: "#a09880", fontSize: 12, display: "block", marginBottom: 4 }}>
          <FileText size={12} style={{ marginRight: 4 }} />或粘贴文本内容（每行一个场景）
        </label>
        <textarea
          value={text} onChange={(e) => setText(e.target.value)}
          className="videobook-input"
          style={{ height: 200, resize: "vertical" }}
          placeholder="粘贴小说文本或场景描述，每行一个场景..."
        />
      </div>
      <button type="button" className="videobook-btn-gold" onClick={handleTextImport} disabled={importing || !text.trim()}>
        {importing ? <Loader2 size={14} className="spin" /> : null}
        {importing ? " 导入中..." : " 导入文本"}
      </button>
    </div>
  );
}
