import { useState } from "react";
import { Video, Loader2, RefreshCw } from "lucide-react";
import type { StoredVideobookWorkspace } from "../../types/novel";

interface StepVideoProps {
  workspace: StoredVideobookWorkspace;
  onUpdate: (ws: Partial<StoredVideobookWorkspace>) => void;
}

export default function StepVideo({ workspace, onUpdate }: StepVideoProps) {
  const [generatingId, setGeneratingId] = useState<string | null>(null);

  async function generateVideo(sceneId: string) {
    setGeneratingId(sceneId);
    try {
      const res = await fetch(`/api/videobook/${workspace.id}/scenes/${sceneId}/video`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error("视频生成失败");
      const ws = await res.json();
      onUpdate({ scenes: workspace.scenes.map((s) => s.id === sceneId ? ws : s) });
    } catch (e) {
      alert(e instanceof Error ? e.message : "视频生成失败");
    } finally {
      setGeneratingId(null);
    }
  }

  async function batchGenerate() {
    const pending = workspace.scenes.filter((s) => s.imageUrl && s.videoStatus !== "ready");
    try {
      const res = await fetch(`/api/videobook/${workspace.id}/scenes/batch-videos`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sceneIds: pending.map((s) => s.id) }),
      });
      if (!res.ok) throw new Error("批量生成失败");
      const ws: StoredVideobookWorkspace = await res.json();
      onUpdate({ scenes: ws.scenes });
    } catch (e) {
      alert(e instanceof Error ? e.message : "批量生成失败");
    }
  }

  const readyForVideo = workspace.scenes.filter((s) => s.imageUrl && s.videoStatus !== "ready");
  const hasVideo = workspace.scenes.filter((s) => s.videoStatus === "ready");

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <div>
          <h3 style={{ color: "#c5a45d", margin: 0 }}>视频管理</h3>
          <span style={{ color: "#888", fontSize: 12 }}>{hasVideo.length}/{workspace.scenes.length} 已生成</span>
        </div>
        <button type="button" style={batchBtnStyle} onClick={batchGenerate} disabled={readyForVideo.length === 0}>
          <RefreshCw size={14} /> 批量生成 ({readyForVideo.length})
        </button>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {workspace.scenes.filter((s) => s.imageUrl).map((scene) => (
          <div key={scene.id} style={{
            background: "#1a1a2e", borderRadius: 8, padding: 12,
            border: "1px solid #2a2a4a", marginBottom: 8,
          }}>
            <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
              {scene.videoUrl ? (
                <video src={`/api/files/${encodeURIComponent(scene.videoUrl)}`} controls
                  style={{ width: 160, height: 90, objectFit: "cover", borderRadius: 4 }} />
              ) : scene.imageUrl ? (
                <img src={`/api/files/${encodeURIComponent(scene.imageUrl)}`} alt={scene.title}
                  style={{ width: 120, height: 80, objectFit: "cover", borderRadius: 4 }} />
              ) : null}
              <div style={{ flex: 1 }}>
                <strong style={{ color: "#c5a45d" }}>#{scene.order + 1} {scene.title}</strong>
                <div style={{ color: "#888", fontSize: 11, marginTop: 4 }}>
                  {scene.videoStatus === "ready" ? "✅ 已生成" : scene.videoStatus === "generating" ? "⏳ 生成中" : "⏸ 待生成"}
                </div>
                {scene.videoStatus !== "ready" && (
                  <button type="button" style={genBtnStyle} onClick={() => generateVideo(scene.id)} disabled={generatingId === scene.id}>
                    {generatingId === scene.id ? <Loader2 size={11} className="spin" /> : null} 生成视频
                  </button>
                )}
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

const genBtnStyle: React.CSSProperties = {
  padding: "4px 10px", background: "transparent", color: "#c5a45d",
  border: "1px solid #c5a45d", borderRadius: 3, cursor: "pointer", fontSize: 11,
  marginTop: 6, display: "inline-flex", alignItems: "center", gap: 4,
};
