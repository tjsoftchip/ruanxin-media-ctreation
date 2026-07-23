import { useState } from "react";
import { AudioLines, Play, Square, Loader2, SkipForward, Music } from "lucide-react";
import type { StoredVideobookWorkspace } from "../../types/novel";

interface StepAudioProps {
  workspace: StoredVideobookWorkspace;
  onUpdate: (ws: Partial<StoredVideobookWorkspace>) => void;
}

export default function StepAudio({ workspace, onUpdate }: StepAudioProps) {
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleBatchGenerate() {
    setLoading(true);
    try {
      const res = await fetch(`/api/videobook/${workspace.id}/batch-generate-audio`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error("生成失败");
      const data = await res.json();
      window.alert(`音频生成完成！成功: ${data.success}/${data.total}`);
    } catch (e) {
      alert(e instanceof Error ? e.message : "生成失败");
    } finally {
      setLoading(false);
    }
  }

  function playAudio(sceneId: string, url: string) {
    if (playingId === sceneId) {
      setPlayingId(null);
      return;
    }
    setPlayingId(sceneId);
    const audio = new Audio(url);
    audio.onended = () => setPlayingId(null);
    audio.play().catch(() => setPlayingId(null));
  }

  const pending = workspace.scenes.filter((s) => s.audioStatus === "pending" || s.audioStatus === "generating").length;

  return (
    <div>
      <h3 className="videobook-section-title">场景音频</h3>
      <p className="videobook-text-secondary">为每个场景生成配音或背景音乐</p>

        {workspace.scenes.some((s) => s.audioSource === "tts" || s.audioSource === undefined) && (
          <p className="videobook-text-muted">提示: 部分场景使用 TTS 语音合成，请确保已配置 TTS API。</p>
        )}

      <button type="button" className="videobook-btn-gold" onClick={handleBatchGenerate} disabled={loading || pending === 0}>
        {loading ? <Loader2 size={14} className="spin" /> : null}
        {loading ? "生成中..." : `批量生成音频 (${pending} 个待处理)`}
      </button>

      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 16 }}>
        {workspace.scenes.map((scene) => (
          <div key={scene.id} className="videobook-card" style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <AudioLines size={20} className="videobook-icon-muted" />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ color: "#f2ead5", fontWeight: 500, fontSize: 13 }}>{scene.title}</div>
              <div className="videobook-text-muted" style={{ fontSize: 10 }}>
                来源: {scene.audioSource === "none" ? "背景音乐" : "TTS"} | 状态: {scene.audioStatus}
              </div>
            </div>
            <div style={{ display: "flex", gap: 4 }}>
              {scene.audioUrl && (
                <button type="button"
                  className={playingId === scene.id ? "videobook-btn-danger" : "videobook-btn-gold"}
                  style={{ padding: "4px 10px", fontSize: 11 }}
                  onClick={() => playAudio(scene.id, scene.audioUrl!)}>
                  {playingId === scene.id ? <Square size={12} /> : <Play size={12} />}
                  {playingId === scene.id ? "停止" : "播放"}
                </button>
              )}
              {scene.audioSource === "none" && !scene.audioUrl && (
                <span className="videobook-text-muted" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <Music size={12} /> 等待生成
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
