import { Image, Video, AudioLines, Loader2, CheckCircle2, XCircle, Clock } from "lucide-react";
import type { VideobookScene } from "../../types/novel";

interface SceneCardProps {
  scene: VideobookScene;
  onEdit?: (scene: VideobookScene) => void;
  onGenerateImage?: (sceneId: string) => void;
  onGenerateVideo?: (sceneId: string) => void;
  onGenerateAudio?: (sceneId: string) => void;
}

const statusIcon = (status: string, size = 12) => {
  switch (status) {
    case "ready": return <CheckCircle2 size={size} color="#4ade80" />;
    case "generating": return <Loader2 size={size} className="spin" color="#c5a45d" />;
    case "error": return <XCircle size={size} color="#ef4444" />;
    default: return <Clock size={size} color="#666" />;
  }
};

export default function SceneCard({ scene, onEdit, onGenerateImage, onGenerateVideo, onGenerateAudio }: SceneCardProps) {
  return (
    <div style={{
      background: "#1a1a2e",
      borderRadius: 8,
      padding: 12,
      border: "1px solid #2a2a4a",
      marginBottom: 8,
      cursor: onEdit ? "pointer" : undefined,
    }} onClick={() => onEdit?.(scene)}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <strong style={{ color: "#c5a45d" }}>#{scene.order + 1} {scene.title}</strong>
        <span style={{ fontSize: 11, color: "#888" }}>{scene.scenePrompt.slice(0, 60)}{scene.scenePrompt.length > 60 ? "..." : ""}</span>
      </div>
      <div style={{ display: "flex", gap: 16, fontSize: 12, color: "#aaa" }}>
        <span><Image size={12} style={{ marginRight: 4 }} />{statusIcon(scene.imageStatus)} {scene.imageStatus}</span>
        <span><Video size={12} style={{ marginRight: 4 }} />{statusIcon(scene.videoStatus)} {scene.videoStatus}</span>
        <span><AudioLines size={12} style={{ marginRight: 4 }} />{statusIcon(scene.audioStatus)} {scene.audioStatus}</span>
      </div>
      <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
        {scene.imageStatus === "pending" && onGenerateImage && (
          <button type="button" style={btnStyle} onClick={(e) => { e.stopPropagation(); onGenerateImage(scene.id); }}>生成图片</button>
        )}
        {scene.imageStatus === "ready" && scene.videoStatus === "pending" && onGenerateVideo && (
          <button type="button" style={btnStyle} onClick={(e) => { e.stopPropagation(); onGenerateVideo(scene.id); }}>生成视频</button>
        )}
        {scene.imageStatus === "ready" && onGenerateAudio && (
          <button type="button" style={btnStyle} onClick={(e) => { e.stopPropagation(); onGenerateAudio(scene.id); }}>生成音频</button>
        )}
      </div>
    </div>
  );
}

const btnStyle: React.CSSProperties = {
  padding: "4px 10px", fontSize: 11, borderRadius: 4, border: "1px solid #c5a45d",
  background: "transparent", color: "#c5a45d", cursor: "pointer",
};
