import { useState } from "react";
import { Layout, Loader2 } from "lucide-react";
import type { StoredVideobookWorkspace } from "../../types/novel";

interface StepComposeProps {
  workspace: StoredVideobookWorkspace;
  onUpdate: (ws: Partial<StoredVideobookWorkspace>) => void;
}

const LAYOUTS = [
  { value: "single", label: "单页", cols: 1 },
  { value: "split-2", label: "二分", cols: 2 },
  { value: "grid-4", label: "四格", cols: 4 },
  { value: "grid-6", label: "六格", cols: 6 },
];

export default function StepCompose({ workspace, onUpdate }: StepComposeProps) {
  const [previewing, setPreviewing] = useState(false);
  const [pages, setPages] = useState<string[]>([]);

  async function handlePreview() {
    setPreviewing(true);
    try {
      const res = await fetch(`/api/videobook/${workspace.id}/compose-pages`, { method: "POST" });
      if (!res.ok) throw new Error("排版预览失败");
      const data = await res.json();
      setPages(data.pages || []);
    } catch (e) {
      alert(e instanceof Error ? e.message : "排版预览失败");
    } finally {
      setPreviewing(false);
    }
  }

  function setLayout(sceneId: string, layout: string) {
    const scenes = workspace.scenes.map((s) =>
      s.id === sceneId ? { ...s, panelLayout: { ...(s.panelLayout || {}), pageLayout: layout as never } } : s
    );
    onUpdate({ scenes });
  }

  const readyScenes = workspace.scenes.filter((s) => s.imageUrl);

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <h3 style={{ color: "#c5a45d", margin: 0 }}>漫画排版</h3>
        <button type="button" style={previewBtnStyle} onClick={handlePreview} disabled={previewing || readyScenes.length === 0}>
          {previewing ? <Loader2 size={14} className="spin" /> : <Layout size={14} />}
          {previewing ? " 生成中..." : " 预览排版"}
        </button>
      </div>
      {pages.length > 0 && (
        <div style={{ marginBottom: 16 }}>
          <span style={{ color: "#888", fontSize: 12 }}>生成了 {pages.length} 页</span>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
            {pages.map((p, i) => (
              <img key={i} src={`/api/files/${encodeURIComponent(p)}`} alt={`Page ${i + 1}`}
                style={{ width: 100, height: 140, objectFit: "cover", borderRadius: 4, border: "1px solid #333" }} />
            ))}
          </div>
        </div>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {readyScenes.map((scene) => (
          <div key={scene.id} style={{
            display: "flex", alignItems: "center", gap: 8,
            background: "#1a1a2e", borderRadius: 6, padding: "8px 12",
            border: "1px solid #2a2a4a",
          }}>
            <span style={{ color: "#c5a45d", fontWeight: 600, minWidth: 60 }}>#{scene.order + 1}</span>
            <span style={{ flex: 1, color: "#ddd", fontSize: 13 }}>{scene.title}</span>
            <div style={{ display: "flex", gap: 4 }}>
              {LAYOUTS.map((l) => (
                <button key={l.value} type="button" style={{
                  ...layoutBtnStyle,
                  background: scene.panelLayout?.pageLayout === l.value ? "#c5a45d" : "transparent",
                  color: scene.panelLayout?.pageLayout === l.value ? "#0d0d1a" : "#888",
                }} onClick={() => setLayout(scene.id, l.value)}>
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

const previewBtnStyle: React.CSSProperties = {
  padding: "6px 14px", background: "#c5a45d", color: "#0d0d1a",
  border: "none", borderRadius: 4, cursor: "pointer", fontSize: 12,
  display: "inline-flex", alignItems: "center", gap: 4,
};

const layoutBtnStyle: React.CSSProperties = {
  padding: "3px 8px", border: "1px solid #555", borderRadius: 3,
  cursor: "pointer", fontSize: 11,
};
