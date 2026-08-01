import { useState } from "react";
import { Clapperboard, Loader2 } from "lucide-react";
import type { StoredVideobookWorkspace } from "../../types/novel";

interface StepVideoProps {
  workspace: StoredVideobookWorkspace;
  onUpdate: (ws: Partial<StoredVideobookWorkspace>) => void;
}

export default function StepVideo({ workspace, onUpdate }: StepVideoProps) {
  const [loading, setLoading] = useState(false);

  async function handleBatchGenerate() {
    setLoading(true);
    try {
      const res = await fetch(`/api/videobook/${workspace.id}/batch-generate-scene-videos`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error("生成失败");
      const data = await res.json();
      window.alert(`视频生成完成！成功: ${data.success}/${data.total}`);
    } catch (e) {
      alert(e instanceof Error ? e.message : "生成失败");
    } finally {
      setLoading(false);
    }
  }

  const pending = workspace.scenes.filter((s) => s.videoStatus === "pending" || s.videoStatus === "generating").length;

  return (
    <div>
      <h3 className="videobook-section-title">场景视频</h3>
      <p className="videobook-text-secondary">为每个场景生成视频（{workspace.scenes.filter((s) => s.videoUrl).length}/{workspace.scenes.length} 已完成）</p>

      <button type="button" className="videobook-btn-gold" onClick={handleBatchGenerate} disabled={loading || pending === 0}>
        {loading ? <Loader2 size={14} className="spin" /> : null}
        {loading ? "生成中..." : `批量生成视频 (${pending} 个待处理)`}
      </button>

      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 16 }}>
        {workspace.scenes.map((scene) => (
          <div key={scene.id} className="videobook-card" style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <Clapperboard size={20} className="videobook-icon-muted" />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ color: "#f2ead5", fontWeight: 500, fontSize: 13 }}>{scene.title}</div>
              <div className="videobook-text-muted" style={{ fontSize: 10 }}>状态: {scene.videoStatus} | 视频: {scene.videoUrl ? "有" : "无"}</div>
              {scene.audioDuration !== undefined ? (
                <div className="videobook-text-muted" style={{ fontSize: 10 }}>音频驱动时长: {scene.audioDuration.toFixed(1)}s</div>
              ) : (scene.utterances?.length ?? 0) > 0 ? (
                <div style={{ fontSize: 10, color: "#e0b158" }}>⚠ 请先生成台词音频</div>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
