import { useState } from "react";
import { Image, Loader2, RefreshCw, ExternalLink } from "lucide-react";
import type { StoredVideobookWorkspace } from "../../types/novel";
import SceneCard from "./SceneCard";

interface StepImagesProps {
  workspace: StoredVideobookWorkspace;
  onUpdate: (ws: Partial<StoredVideobookWorkspace>) => void;
}

export default function StepImages({ workspace, onUpdate }: StepImagesProps) {
  const [generatingId, setGeneratingId] = useState<string | null>(null);

  async function generateImage(sceneId: string) {
    setGeneratingId(sceneId);
    try {
      const res = await fetch(`/api/videobook/${workspace.id}/scenes/${sceneId}/image`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error("图片生成失败");
      const ws = await res.json();
      onUpdate({ scenes: workspace.scenes.map((s) => s.id === sceneId ? ws : s) });
    } catch (e) {
      alert(e instanceof Error ? e.message : "图片生成失败");
    } finally {
      setGeneratingId(null);
    }
  }

  async function batchGenerate() {
    const pendingIds = workspace.scenes.filter((s) => s.imageStatus !== "ready" && s.imageStatus !== "generating").map((s) => s.id);
    if (!pendingIds.length) { alert("所有场景均已生成图片。"); return; }
    try {
      const res = await fetch(`/api/videobook/${workspace.id}/scenes/batch-images`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sceneIds: pendingIds }),
      });
      if (!res.ok) throw new Error("批量生成失败");
      const ws: StoredVideobookWorkspace = await res.json();
      onUpdate({ scenes: ws.scenes });
    } catch (e) {
      alert(e instanceof Error ? e.message : "批量生成失败");
    }
  }

  const pending = workspace.scenes.filter((s) => s.imageStatus === "pending").length;
  const ready = workspace.scenes.filter((s) => s.imageStatus === "ready").length;

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <div>
          <h3 style={{ color: "#c5a45d", margin: 0 }}>图片管理</h3>
          <span style={{ color: "#888", fontSize: 12 }}>{ready}/{workspace.scenes.length} 已生成</span>
        </div>
        <button type="button" style={batchBtnStyle} onClick={batchGenerate} disabled={pending === 0}>
          <RefreshCw size={14} /> 批量生成 ({pending})
        </button>
      </div>
      <div>
        {workspace.scenes.filter((s) => s.imageStatus !== "ready").map((scene) => (
          <SceneCard key={scene.id} scene={scene} onGenerateImage={generateImage} />
        ))}
        {workspace.scenes.filter((s) => s.imageStatus === "ready").map((scene) => (
          <div key={scene.id} style={{
            background: "#1a1a2e", borderRadius: 8, padding: 12, marginBottom: 8,
            border: "1px solid #2a2a4a",
          }}>
            <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
              {scene.imageUrl && (
                <img src={`/api/files/${encodeURIComponent(scene.imageUrl)}`} alt={scene.title}
                  style={{ width: 120, height: 80, objectFit: "cover", borderRadius: 4 }} />
              )}
              <div style={{ flex: 1 }}>
                <strong style={{ color: "#c5a45d" }}>#{scene.order + 1} {scene.title}</strong>
                <p style={{ color: "#888", fontSize: 11, margin: "4px 0" }}>{scene.scenePrompt}</p>
                <div style={{ display: "flex", gap: 6 }}>
                  <button type="button" style={smallBtnStyle} onClick={() => generateImage(scene.id)}>
                    <RefreshCw size={11} /> 重新生成
                  </button>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const batchBtnStyle: React.CSSProperties = {
  padding: "6px 14px", background: "#c5a45d", color: "#0d0d1a",
  border: "none", borderRadius: 4, cursor: "pointer", fontSize: 12,
  display: "inline-flex", alignItems: "center", gap: 4,
};

const smallBtnStyle: React.CSSProperties = {
  padding: "3px 8px", background: "transparent", color: "#c5a45d",
  border: "1px solid #c5a45d", borderRadius: 3, cursor: "pointer", fontSize: 11,
  display: "inline-flex", alignItems: "center", gap: 3,
};
