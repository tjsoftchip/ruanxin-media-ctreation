import { useState } from "react";
import { Image, Loader2, RefreshCw } from "lucide-react";
import type { StoredVideobookWorkspace, VideobookScene } from "../../types/novel";
import { resolveImageSrc, openImageInNewTab } from "./utils";

interface StepImagesProps {
  workspace: StoredVideobookWorkspace;
  onUpdate: (ws: Partial<StoredVideobookWorkspace>) => void;
}

export default function StepImages({ workspace, onUpdate }: StepImagesProps) {
  const [batchLoading, setBatchLoading] = useState(false);
  const [loadingSceneIds, setLoadingSceneIds] = useState<Set<string>>(new Set());

  async function handleBatchGenerate() {
    setBatchLoading(true);
    try {
      const res = await fetch(`/api/videobook/${workspace.id}/scenes/batch-images`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error("生成失败");
      const data = await res.json();
      if (data.type === "videobook" && Array.isArray(data.scenes)) {
        onUpdate({ scenes: data.scenes });
      }
      const done = (data.scenes || workspace.scenes).filter((s: VideobookScene) => s.imageStatus === "ready").length;
      const total = (data.scenes || workspace.scenes).length;
      window.alert(`图片生成完成！成功: ${done}/${total}`);
    } catch (e) {
      alert(e instanceof Error ? e.message : "生成失败");
    } finally {
      setBatchLoading(false);
    }
  }

  async function handleGenerateSingle(sceneId: string, regenerate: boolean) {
    setLoadingSceneIds((prev) => new Set(prev).add(sceneId));
    try {
      const res = await fetch(`/api/videobook/${workspace.id}/scenes/${sceneId}/image`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ regenerate }),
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

  const pending = workspace.scenes.filter((s) => s.imageStatus === "pending" || s.imageStatus === "generating").length;
  const done = workspace.scenes.filter((s) => s.imageStatus === "ready").length;

  return (
    <div>
      <h3 className="videobook-section-title">场景图片</h3>
      <p className="videobook-text-secondary">为每个场景生成配图（{done}/{workspace.scenes.length} 已完成）</p>

      <button type="button" className="videobook-btn-gold" onClick={handleBatchGenerate} disabled={batchLoading || pending === 0}>
        {batchLoading ? <Loader2 size={14} className="spin" /> : null}
        {batchLoading ? "生成中..." : `批量生成图片 (${pending} 个待处理)`}
      </button>

      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 16 }}>
        {workspace.scenes.map((scene) => {
          const imgSrc = resolveImageSrc(scene.imageUrl);
          const isGen = loadingSceneIds.has(scene.id);
          const ready = scene.imageStatus === "ready" && imgSrc;
          return (
            <div key={scene.id} className="videobook-card" style={{ display: "flex", alignItems: "center", gap: 12 }}>
               <div style={{ width: 80, height: 60, borderRadius: 4, overflow: "hidden", background: "rgba(9,9,8,0.76)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                 {imgSrc ? (
                   <img src={imgSrc} alt={scene.title}
                      style={{ width: "100%", height: "100%", objectFit: "cover", cursor: "pointer" }}
                      onClick={() => openImageInNewTab(imgSrc)} />
                 ) : (
                   <Image size={20} className="videobook-icon-muted" />
                 )}
               </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ color: "#f2ead5", fontWeight: 500, fontSize: 13 }}>{scene.title}</div>
                <div className="videobook-text-muted" style={{ fontSize: 10 }}>状态: {scene.imageStatus}</div>
                 {scene.imageStatus === "error" && scene.imageError && (
                  <div className="videobook-text-muted" style={{ fontSize: 9, color: "#f85555" }} title={scene.imageError}>{scene.imageError.slice(0, 50)}</div>
                )}
              </div>
              <div style={{ display: "flex", gap: 4 }}>
                {ready && (
                  <button
                    type="button"
                    className="videobook-btn-ghost-sm"
                    style={{ fontSize: 10, padding: "2px 8px" }}
                    onClick={() => handleGenerateSingle(scene.id, true)}
                    disabled={isGen}
                    title="重新生成"
                  >
                    {isGen ? <Loader2 size={10} className="spin" /> : <RefreshCw size={10} />}
                    {isGen ? "重生成" : "重新生成"}
                  </button>
                )}
                {scene.imageStatus !== "ready" && scene.imageStatus !== "generating" && !isGen && (
                  <button
                    type="button"
                    className="videobook-btn-ghost-sm"
                    style={{ fontSize: 10, padding: "2px 8px" }}
                    onClick={() => handleGenerateSingle(scene.id, false)}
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
