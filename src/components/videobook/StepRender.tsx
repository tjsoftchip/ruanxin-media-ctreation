import { useState } from "react";
import { Video, BookOpen, Headphones, Loader2, Download } from "lucide-react";

interface StepRenderProps {
  workspaceId: string;
  workspaceName: string;
}

type Format = "video" | "comic" | "audiobook-comic";

const FORMATS: { value: Format; label: string; icon: typeof Video; desc: string }[] = [
  { value: "video", label: "漫剧", icon: Video, desc: "场景图片+视频+音频 → MP4" },
  { value: "comic", label: "漫画集", icon: BookOpen, desc: "图片拼接排版 → PDF" },
  { value: "audiobook-comic", label: "有声漫画", icon: Headphones, desc: "漫画页面+音频 → MP4" },
];

export default function StepRender({ workspaceId, workspaceName }: StepRenderProps) {
  const [format, setFormat] = useState<Format>("video");
  const [rendering, setRendering] = useState(false);
  const [result, setResult] = useState<{ outputPath?: string; pageCount?: number; sceneCount?: number } | null>(null);

  async function handleRender() {
    setRendering(true);
    setResult(null);
    try {
      const res = await fetch(`/api/videobook/${workspaceId}/render?format=${format}`, { method: "POST" });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "合成失败" }));
        throw new Error(err.error || "合成失败");
      }
      const data = await res.json();
      setResult(data);
    } catch (e) {
      alert(e instanceof Error ? e.message : "合成失败");
    } finally {
      setRendering(false);
    }
  }

  return (
    <div>
      <h3 style={{ color: "#c5a45d", marginBottom: 16 }}>合成输出</h3>
      <div style={{ display: "flex", gap: 12, marginBottom: 20 }}>
        {FORMATS.map((f) => (
          <button key={f.value} type="button" onClick={() => setFormat(f.value)}
            style={{
              flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 8,
              padding: 20, borderRadius: 8, cursor: "pointer",
              background: format === f.value ? "#c5a45d" : "#1a1a2e",
              border: format === f.value ? "1px solid #c5a45d" : "1px solid #2a2a4a",
              color: format === f.value ? "#0d0d1a" : "#ddd",
            }}>
            <f.icon size={24} />
            <span style={{ fontWeight: 600 }}>{f.label}</span>
            <small style={{ fontSize: 11, opacity: 0.7 }}>{f.desc}</small>
          </button>
        ))}
      </div>
      <button type="button" onClick={handleRender} disabled={rendering}
        style={{
          width: "100%", padding: "10px 0", borderRadius: 6, cursor: "pointer",
          background: "#c5a45d", color: "#0d0d1a", border: "none", fontSize: 14,
          display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
        }}>
        {rendering ? <Loader2 size={16} className="spin" /> : <Download size={16} />}
        {rendering ? " 合成中..." : ` 合成 ${FORMATS.find((f) => f.value === format)?.label}`}
      </button>
      {result && (
        <div style={{
          marginTop: 16, padding: 12, background: "#1a1a2e", borderRadius: 6,
          border: "1px solid #2a2a4a",
        }}>
          <h4 style={{ color: "#4ade80", margin: "0 0 8px" }}>✅ 合成完成</h4>
          {result.pageCount && <div style={{ color: "#aaa", fontSize: 13 }}>共 {result.pageCount} 页</div>}
          {result.sceneCount && <div style={{ color: "#aaa", fontSize: 13 }}>共 {result.sceneCount} 个场景</div>}
          {result.outputPath && (
            <div style={{ color: "#888", fontSize: 11, wordBreak: "break-all", marginTop: 4 }}>
              输出路径: {result.outputPath}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
