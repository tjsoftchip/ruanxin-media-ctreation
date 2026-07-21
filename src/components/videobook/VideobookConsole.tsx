import { useState, useCallback } from "react";
import { Video, Upload, List, Image, Layout, Clapperboard, AudioLines, Download, Save } from "lucide-react";
import type { StoredVideobookWorkspace } from "../../types/novel";
import StepImport from "./StepImport";
import StepScenes from "./StepScenes";
import StepImages from "./StepImages";
import StepCompose from "./StepCompose";
import StepVideo from "./StepVideo";
import StepAudio from "./StepAudio";
import StepRender from "./StepRender";

interface VideobookConsoleProps {
  workspace: StoredVideobookWorkspace;
  onPatch: (updates: Partial<StoredVideobookWorkspace>) => void;
  onSave: () => void;
}

const STEPS = [
  { key: 0, label: "导入", icon: Upload },
  { key: 1, label: "场景", icon: List },
  { key: 2, label: "图片", icon: Image },
  { key: 3, label: "排版", icon: Layout },
  { key: 4, label: "视频", icon: Clapperboard },
  { key: 5, label: "音频", icon: AudioLines },
  { key: 6, label: "合成", icon: Download },
];

export default function VideobookConsole({ workspace, onPatch, onSave }: VideobookConsoleProps) {
  const [currentStep, setCurrentStep] = useState(0);
  const [saving, setSaving] = useState(false);

  const handleUpdate = useCallback(
    (updates: Partial<StoredVideobookWorkspace>) => {
      onPatch({ ...updates, updatedAt: new Date().toISOString() });
    },
    [onPatch]
  );

  const handleSave = useCallback(async () => {
    setSaving(true);
    try {
      await onSave();
    } finally {
      setSaving(false);
    }
  }, [onSave]);

  return (
    <div style={rootStyle}>
      <div style={titleBarStyle}>
        <Video size={16} color="#c5a45d" />
        <input value={workspace.name} onChange={(e) => handleUpdate({ name: e.target.value })}
          style={titleInputStyle} />
        <span style={{ fontSize: 11, color: "#888", marginLeft: 8 }}>
          {workspace.scenes.length} 场景 · {workspace.characters.length} 角色
        </span>
        <div style={{ flex: 1 }} />
        <span style={{
          padding: "2px 8px", borderRadius: 4, fontSize: 11,
          background: "#2a2a4a", color: "#c5a45d",
        }}>{workspace.status}</span>
        <button type="button" onClick={handleSave} style={saveBtnStyle} disabled={saving}>
          <Save size={14} /> {saving ? "保存中..." : "保存"}
        </button>
      </div>
      <div style={bodyStyle}>
        <aside style={sidebarStyle}>
          {STEPS.map((step) => (
            <button key={step.key} type="button" onClick={() => setCurrentStep(step.key)}
              style={{
                ...stepBtnStyle,
                background: currentStep === step.key ? "#c5a45d" : "transparent",
                color: currentStep === step.key ? "#0d0d1a" : "#888",
              }}>
              <step.icon size={14} />
              <span>{step.label}</span>
            </button>
          ))}
        </aside>
        <main style={mainStyle}>
          {currentStep === 0 && (
            <StepImport workspace={workspace} onUpdate={handleUpdate} onNext={() => setCurrentStep(1)} />
          )}
          {currentStep === 1 && <StepScenes workspace={workspace} onUpdate={handleUpdate} />}
          {currentStep === 2 && <StepImages workspace={workspace} onUpdate={handleUpdate} />}
          {currentStep === 3 && <StepCompose workspace={workspace} onUpdate={handleUpdate} />}
          {currentStep === 4 && <StepVideo workspace={workspace} onUpdate={handleUpdate} />}
          {currentStep === 5 && <StepAudio workspace={workspace} onUpdate={handleUpdate} />}
          {currentStep === 6 && (
            <StepRender workspaceId={workspace.id} workspaceName={workspace.name} />
          )}
        </main>
      </div>
    </div>
  );
}

const rootStyle: React.CSSProperties = {
  display: "flex", flexDirection: "column", height: "100%", background: "#0d0d1a",
};

const titleBarStyle: React.CSSProperties = {
  display: "flex", alignItems: "center", gap: 8,
  padding: "8px 16px", background: "#16162a",
  borderBottom: "1px solid #2a2a4a",
};

const titleInputStyle: React.CSSProperties = {
  background: "transparent", border: "none", color: "#ddd",
  fontSize: 15, fontWeight: 600, outline: "none", flex: 1, maxWidth: 300,
};

const saveBtnStyle: React.CSSProperties = {
  padding: "4px 12px", background: "#c5a45d", color: "#0d0d1a",
  border: "none", borderRadius: 4, cursor: "pointer", fontSize: 12,
  display: "inline-flex", alignItems: "center", gap: 4,
};

const bodyStyle: React.CSSProperties = {
  display: "flex", flex: 1, overflow: "hidden",
};

const sidebarStyle: React.CSSProperties = {
  width: 160, background: "#111128", padding: "8px 0",
  display: "flex", flexDirection: "column", gap: 2, borderRight: "1px solid #2a2a4a",
};

const stepBtnStyle: React.CSSProperties = {
  display: "flex", alignItems: "center", gap: 8,
  padding: "8px 16px", border: "none", cursor: "pointer",
  fontSize: 13, textAlign: "left", width: "100%",
};

const mainStyle: React.CSSProperties = {
  flex: 1, padding: 20, overflow: "auto", color: "#ddd",
};
