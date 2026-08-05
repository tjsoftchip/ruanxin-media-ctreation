import { Image, Layout } from "lucide-react";
import type { StoredVideobookWorkspace } from "../../types/novel";
import { resolveImageSrc, openImageInNewTab } from "./utils";

interface StepComposeProps {
  workspace: StoredVideobookWorkspace;
  onUpdate: (ws: Partial<StoredVideobookWorkspace>) => void;
}

function GridPreview({ layout }: { layout: string }) {
  const cellStyle = { width: 10, height: 8, background: "currentColor", borderRadius: 1 };
  const gap = 1;

  if (layout === "single") {
    return (
      <div style={{ display: "flex", width: 22, height: 18, border: "1px solid currentColor", borderRadius: 2, padding: 1, opacity: 0.6 }}>
        <div style={{ ...cellStyle, width: "100%", height: "100%" }} />
      </div>
    );
  }
  if (layout === "split-2") {
    return (
      <div style={{ display: "flex", flexDirection: "column", width: 22, height: 18, gap, padding: 1, opacity: 0.6 }}>
        <div style={{ ...cellStyle, width: "100%", flex: 1 }} />
        <div style={{ ...cellStyle, width: "100%", flex: 1 }} />
      </div>
    );
  }
  if (layout === "grid-4") {
    return (
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", width: 22, height: 18, gap, padding: 1, opacity: 0.6 }}>
        <div style={cellStyle} /><div style={cellStyle} />
        <div style={cellStyle} /><div style={cellStyle} />
      </div>
    );
  }
  if (layout === "grid-6") {
    return (
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", width: 28, height: 18, gap, padding: 1, opacity: 0.6 }}>
        <div style={cellStyle} /><div style={cellStyle} /><div style={cellStyle} />
        <div style={cellStyle} /><div style={cellStyle} /><div style={cellStyle} />
      </div>
    );
  }
  return null;
}

const LAYOUTS = [
  { value: "single", label: "单页", desc: "每页1张" },
  { value: "split-2", label: "二分格", desc: "每页2张" },
  { value: "grid-4", label: "四宫格", desc: "每页4张" },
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
    const src = first?.imageUrl ? resolveImageSrc(first.imageUrl) : null;
    if (src) {
      openImageInNewTab(src);
    } else {
      alert("没有可预览的图片，请先生成图片。");
    }
  }

  return (
    <div>
      <h3 className="videobook-section-title">排版布局</h3>
      <p className="videobook-text-secondary">
        为每个场景选择页面布局方式（选中的布局决定该场景所在页的排版）
        {workspace.scenes.filter((s) => s.imageUrl).length} 个场景有图片
      </p>

      <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 16 }}>
        <button type="button" className="videobook-btn-gold" onClick={handlePreview}>
          <Image size={14} /> 预览首张
        </button>
        <span className="videobook-text-muted" style={{ fontSize: 11 }}>
          提示：每页的第一个场景决定该页的排版。如选四宫格，每4个连续场景组成一页，排列顺序为：左上→右上→左下→右下
        </span>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {workspace.scenes.map((scene) => {
          const currentLayout = scene.panelLayout?.pageLayout || "grid-4";
          return (
            <div key={scene.id} className="videobook-card" style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <Layout size={16} className="videobook-icon-muted" />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ color: "#f2ead5", fontWeight: 500, fontSize: 13 }}>{scene.title}</div>
                <div className="videobook-text-muted" style={{ fontSize: 10 }}>图片: {scene.imageUrl ? "有" : "无"} · 当前: {LAYOUTS.find((l) => l.value === currentLayout)?.label || currentLayout}</div>
              </div>
              <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                {LAYOUTS.map((l) => (
                  <button key={l.value} type="button" onClick={() => setLayout(scene.id, l.value)}
                    className={currentLayout === l.value ? "videobook-btn-gold" : "videobook-btn-outline"}
                    style={{ padding: "4px 10px", fontSize: 11, display: "flex", alignItems: "center", gap: 4 }}>
                    <GridPreview layout={l.value} />
                    {l.label}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
