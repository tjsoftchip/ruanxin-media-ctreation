import type { StoredVideobookWorkspace } from "../../types/novel";

interface StepAudioProps {
  workspace: StoredVideobookWorkspace;
  onUpdate: (ws: Partial<StoredVideobookWorkspace>) => void;
}

export default function StepAudio({ workspace, onUpdate }: StepAudioProps) {
  const readyImages = workspace.scenes.filter((s) => s.imageStatus === "ready");

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <h3 style={{ color: "#c5a45d", margin: 0 }}>音频管理</h3>
        <span style={{ color: "#888", fontSize: 12 }}>
          {workspace.scenes.filter((s) => s.audioStatus === "ready").length}/{workspace.scenes.length} 已生成
        </span>
      </div>
      <div style={{ color: "#aaa", fontSize: 13, marginBottom: 16, padding: 12, background: "#1a1a2e", borderRadius: 6, border: "1px solid #2a2a4a" }}>
        音频将通过 TTS 服务生成。请确保 TTS 服务已配置。
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {readyImages.map((scene) => (
          <div key={scene.id} style={{
            display: "flex", alignItems: "center", gap: 12,
            background: "#1a1a2e", borderRadius: 6, padding: "8px 12",
            border: "1px solid #2a2a4a",
          }}>
            <span style={{ color: "#c5a45d", fontWeight: 600, minWidth: 60 }}>#{scene.order + 1}</span>
            <span style={{ flex: 1, color: "#ddd", fontSize: 13 }}>{scene.title}</span>
            <span style={{ fontSize: 11, color: scene.audioUrl ? "#4ade80" : "#666" }}>
              {scene.audioUrl ? "✅ 有音频" : "⏸ 待生成"}
            </span>
            {scene.audioUrl && (
              <audio src={`/api/files/${encodeURIComponent(scene.audioUrl)}`} controls
                style={{ height: 30, maxWidth: 200 }} />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
