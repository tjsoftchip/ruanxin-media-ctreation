import { useState } from "react";
import { Clapperboard, Loader2, RefreshCw } from "lucide-react";
import type { StoredVideobookWorkspace, VideobookScene } from "../../types/novel";

interface StepVideoProps {
  workspace: StoredVideobookWorkspace;
  onUpdate: (ws: Partial<StoredVideobookWorkspace>) => void;
}

export default function StepVideo({ workspace, onUpdate }: StepVideoProps) {
  const [loading, setLoading] = useState(false);
  const [loadingSceneIds, setLoadingSceneIds] = useState<Set<string>>(new Set());

  async function handleBatchGenerate() {
    setLoading(true);
    try {
      const res = await fetch(`/api/videobook/${workspace.id}/batch-generate-scene-videos`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error("生成失败");
      const data = await res.json();
      if (data.type === "videobook" && Array.isArray(data.scenes)) {
        onUpdate({ scenes: data.scenes });
      }
      const done = (data.scenes || workspace.scenes).filter((s: VideobookScene) => s.videoStatus === "ready").length;
      const total = (data.scenes || workspace.scenes).length;
      window.alert(`视频生成完成！成功: ${done}/${total}`);
    } catch (e) {
      alert(e instanceof Error ? e.message : "生成失败");
    } finally {
      setLoading(false);
    }
  }

  async function handleGenerateSingle(sceneId: string) {
    setLoadingSceneIds((prev) => new Set(prev).add(sceneId));
    try {
      const res = await fetch(`/api/videobook/${workspace.id}/scenes/${sceneId}/video`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error("生成失败");
      const updated: VideobookScene = await res.json();
      onUpdate({
        scenes: workspace.scenes.map((s) => s.id === sceneId ? updated : s),
      });
    } catch (e) {
      alert(e instanceof Error ? e.message : "生成失败");
    } finally {
      setLoadingSceneIds((prev) => {
        const next = new Set(prev);
        next.delete(sceneId);
        return next;
      });
    }
  }

  const pending = workspace.scenes.filter((s) => s.videoStatus === "pending" || s.videoStatus === "generating").length;
  const done = workspace.scenes.filter((s) => s.videoStatus === "ready").length;

  return (
    <div>
      <h3 className="videobook-section-title">场景视频</h3>
      <p className="videobook-text-secondary">为每个场景生成视频（{done}/{workspace.scenes.length} 已完成）</p>

      <button type="button" className="videobook-btn-gold" onClick={handleBatchGenerate} disabled={loading || pending === 0}>
        {loading ? <Loader2 size={14} className="spin" /> : null}
        {loading ? "生成中..." : `批量生成视频 (${pending} 个待处理)`}
      </button>

      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 16 }}>
        {workspace.scenes.map((scene) => {
          const isGen = loadingSceneIds.has(scene.id);
          const ready = scene.videoStatus === "ready";
          return (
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
                {!scene.imageUrl && (
                  <div style={{ fontSize: 10, color: "#f85555" }}>⚠ 请先生成图片</div>
                )}
                {scene.videoStatus === "error" && scene.videoError && (
                  <div className="videobook-text-muted" style={{ fontSize: 9, color: "#f85555" }} title={scene.videoError}>{scene.videoError.slice(0, 80)}</div>
                )}
              </div>
              <div style={{ display: "flex", gap: 4 }}>
                {ready && (
                  <button
                    type="button"
                    className="videobook-btn-ghost-sm"
                    style={{ fontSize: 10, padding: "2px 8px" }}
                    onClick={() => handleGenerateSingle(scene.id)}
                    disabled={isGen}
                    title="重新生成"
                  >
                    {isGen ? <Loader2 size={10} className="spin" /> : <RefreshCw size={10} />}
                    {isGen ? "重生成" : "重新生成"}
                  </button>
                )}
                {!ready && scene.videoStatus !== "generating" && !isGen && (
                  <button
                    type="button"
                    className="videobook-btn-ghost-sm"
                    style={{ fontSize: 10, padding: "2px 8px" }}
                    onClick={() => handleGenerateSingle(scene.id)}
                    disabled={!scene.imageUrl}
                    title={scene.imageUrl ? "生成视频" : "请先生成图片"}
                  >
                    生成
                  </button>
                )}
              </div>
              {isGen && (
                <Loader2 size={14} className="spin" />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
