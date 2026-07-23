import { useState } from "react";
import { Download, CheckCircle2, Loader2 } from "lucide-react";

interface StepRenderProps {
  workspaceId: string;
  workspaceName: string;
}

const FORMATS = [
  { value: "mp4", label: "MP4 视频" },
  { value: "gif", label: "GIF 动图" },
  { value: "zip", label: "ZIP 素材包" },
];

export default function StepRender({ workspaceId, workspaceName }: StepRenderProps) {
  const [format, setFormat] = useState("mp4");
  const [rendering, setRendering] = useState(false);

  async function handleRender() {
    setRendering(true);
    try {
      const res = await fetch(`/api/videobook/${workspaceId}/render`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format }),
      });
      if (!res.ok) throw new Error("合成失败");
      const data = await res.json();
      if (data.url) {
        window.open(`/api/files/${encodeURIComponent(data.url)}`, "_blank");
      } else {
        window.alert("合成完成！文件已生成。");
      }
    } catch (e) {
      alert(e instanceof Error ? e.message : "合成失败");
    } finally {
      setRendering(false);
    }
  }

  return (
    <div>
      <h3 className="videobook-section-title">合成输出</h3>
      <p className="videobook-text-secondary">选择输出格式并生成最终文件</p>

      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        {FORMATS.map((f) => (
          <button key={f.value} type="button"
            className={format === f.value ? "videobook-btn-gold" : "videobook-card"}
            style={{ flex: 1, padding: "16px 12px", cursor: "pointer", fontSize: 13, textAlign: "center", border: format === f.value ? "1px solid #c5a45d" : "1px solid rgba(197,164,93,0.2)" }}
            onClick={() => setFormat(f.value)}>
            {f.label}
            {format === f.value && <CheckCircle2 size={14} style={{ marginLeft: 6, display: "inline" }} />}
          </button>
        ))}
      </div>

      <button type="button" className="videobook-btn-gold" onClick={handleRender} disabled={rendering}>
        {rendering ? <Loader2 size={14} className="spin" /> : <Download size={14} />}
        {rendering ? "合成中..." : `合成 ${FORMATS.find((f) => f.value === format)?.label}`}
      </button>
    </div>
  );
}
