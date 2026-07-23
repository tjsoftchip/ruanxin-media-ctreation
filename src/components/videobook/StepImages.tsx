import { useState } from "react";
import { Image, Loader2 } from "lucide-react";
import type { StoredVideobookWorkspace } from "../../types/novel";

interface StepImagesProps {
  workspace: StoredVideobookWorkspace;
  onUpdate: (ws: Partial<StoredVideobookWorkspace>) => void;
}

export default function StepImages({ workspace, onUpdate }: StepImagesProps) {
  const [loading, setLoading] = useState(false);

  async function handleBatchGenerate() {
    setLoading(true);
    try {
      const res = await fetch(`/api/videobook/${workspace.id}/batch-generate-scene-images`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error("生成失败");
      const data = await res.json();
      window.alert(`图片生成完成！成功: ${data.success}/${data.total}`);
    } catch (e) {
      alert(e instanceof Error ? e.message : "生成失败");
    } finally {
      setLoading(false);
    }
  }

  const pending = workspace.scenes.filter((s) => s.imageStatus === "pending" || s.imageStatus === "generating").length;
  const done = workspace.scenes.filter((s) => s.imageStatus === "ready").length;

  return (
    <div>
      <h3 className="videobook-section-title">场景图片</h3>
      <p className="videobook-text-secondary">为每个场景生成配图（{done}/{workspace.scenes.length} 已完成）</p>

      <button type="button" className="videobook-btn-gold" onClick={handleBatchGenerate} disabled={loading || pending === 0}>
        {loading ? <Loader2 size={14} className="spin" /> : null}
        {loading ? "生成中..." : `批量生成图片 (${pending} 个待处理)`}
      </button>

      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 16 }}>
        {workspace.scenes.map((scene) => (
          <div key={scene.id} className="videobook-card" style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 80, height: 60, borderRadius: 4, overflow: "hidden", background: "rgba(9,9,8,0.76)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              {scene.imageUrl ? (
                <img src={`/api/files/${encodeURIComponent(scene.imageUrl)}`} alt={scene.title}
                  style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              ) : (
                <Image size={20} className="videobook-icon-muted" />
              )}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ color: "#f2ead5", fontWeight: 500, fontSize: 13 }}>{scene.title}</div>
              <div className="videobook-text-muted" style={{ fontSize: 10 }}>状态: {scene.imageStatus}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
