import { useState } from "react";
import { Upload, FileText, BookOpen, Loader2 } from "lucide-react";
import type { StoredVideobookWorkspace } from "../../types/novel";

interface StepImportProps {
  workspace: StoredVideobookWorkspace;
  onUpdate: (ws: Partial<StoredVideobookWorkspace>) => void;
  onNext: () => void;
}

export default function StepImport({ workspace, onUpdate, onNext }: StepImportProps) {
  const [text, setText] = useState("");
  const [importing, setImporting] = useState(false);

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
    const novelId = prompt("请输入小说工作区 ID：");
    if (!novelId) return;
    setImporting(true);
    try {
      const res = await fetch(`/api/videobook/${workspace.id}/import-novel`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ novelId }),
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
        <button type="button" className="videobook-card" style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 8, padding: 24, cursor: "pointer", fontSize: 14, color: "#c5a45d", borderColor: "rgba(197,164,93,0.3)" }} onClick={handleNovelImport} disabled={importing}>
          <BookOpen size={24} />
          <span>从小说导入</span>
          <small style={{ color: "#7a7360", fontSize: 12 }}>从已有的小说工作区导入角色和章节</small>
        </button>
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
