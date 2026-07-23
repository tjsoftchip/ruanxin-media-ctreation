import { CheckCircle2, Loader2, XCircle, Clock } from "lucide-react";
import type { VideobookScene } from "../../types/novel";

interface SceneCardProps {
  scene: VideobookScene;
}

export default function SceneCard({ scene }: SceneCardProps) {
  const statusIcon = () => {
    if (scene.imageStatus === "ready") return <CheckCircle2 size={14} style={{ color: "#4ade80" }} />;
    if (scene.imageStatus === "generating") return <Loader2 size={14} style={{ color: "#c5a45d" }} className="spin" />;
    if (scene.imageStatus === "error") return <XCircle size={14} style={{ color: "#ef4444" }} />;
    return <Clock size={14} className="videobook-icon-muted" />;
  };

  return (
    <div className="videobook-card" style={{ display: "flex", alignItems: "center", gap: 8 }}>
      {statusIcon()}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ color: "#c5a45d", fontWeight: 500, fontSize: 13 }}>{scene.title}</div>
        <div className="videobook-text-muted" style={{ fontSize: 10 }}>
          图片: {scene.imageStatus} | 视频: {scene.videoStatus} | 音频: {scene.audioStatus}
        </div>
      </div>
      <button type="button" className="videobook-btn-ghost-sm">详情</button>
    </div>
  );
}
