import { Image, Layout } from "lucide-react";
import type { StoredVideobookWorkspace } from "../../types/novel";

interface StepComposeProps {
  workspace: StoredVideobookWorkspace;
  onUpdate: (ws: Partial<StoredVideobookWorkspace>) => void;
}

const LAYOUTS = [
  { value: "single", label: "单页" },
  { value: "split-2", label: "二分格" },
  { value: "grid-4", label: "四宫格" },
];

export default function StepCompose({ workspace, onUpdate }: StepComposeProps) {
  function setLayout(sceneId: string, layout: string) {
    onUpdate({
      scenes: workspace.scenes.map((s) =>
        s.id === sceneId
          ? { ...s, panelLayout: { ...(s.panelLayout || {}), pageLayout: layout as "single" | "split-2" | "grid-4" | "grid-6" } }
          : s
      ),
    });
  }

  function handlePreview() {
    const first = workspace.scenes.find((s) => s.imageUrl);
    if (first?.imageUrl) {
      window.open(`/api/files/${encodeURIComponent(first.imageUrl)}`, "_blank");
    } else {
      alert("没有可预览的图片，请先生成图片。");
    }
  }

  return (
    <div>
      <h3 className="videobook-section-title">排版布局</h3>
      <p className="videobook-text-secondary">为每个场景选择页面布局方式（{workspace.scenes.filter((s) => s.imageUrl).length} 个场景有图片）</p>

      <button type="button" className="videobook-btn-gold" onClick={handlePreview}>
        <Image size={14} /> 预览首张
      </button>

      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 16 }}>
        {workspace.scenes.map((scene) => (
          <div key={scene.id} className="videobook-card" style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <Layout size={16} className="videobook-icon-muted" />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ color: "#f2ead5", fontWeight: 500, fontSize: 13 }}>{scene.title}</div>
              <div className="videobook-text-muted" style={{ fontSize: 10 }}>图片: {scene.imageUrl ? "有" : "无"}</div>
            </div>
            <div style={{ display: "flex", gap: 4 }}>
              {LAYOUTS.map((l) => (
                <button key={l.value} type="button" onClick={() => setLayout(scene.id, l.value)}
                  className={scene.panelLayout?.pageLayout === l.value ? "videobook-btn-gold" : "videobook-btn-outline"}
                  style={{ padding: "4px 10px", fontSize: 11 }}>
                  {l.label}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
