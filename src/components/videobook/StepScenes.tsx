import { useState } from "react";
import { Plus, Trash2, GripVertical } from "lucide-react";
import type { StoredVideobookWorkspace, VideobookScene } from "../../types/novel";

interface StepScenesProps {
  workspace: StoredVideobookWorkspace;
  onUpdate: (ws: Partial<StoredVideobookWorkspace>) => void;
}

export default function StepScenes({ workspace, onUpdate }: StepScenesProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editPrompt, setEditPrompt] = useState("");

  function addScene() {
    const newScene: VideobookScene = {
      id: `scene-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      order: workspace.scenes.length,
      title: `场景 ${workspace.scenes.length + 1}`,
      scenePrompt: "",
      cameraDirection: undefined,
      characterIds: [],
      imageStatus: "pending", imageUrl: null, imageSource: null,
      videoStatus: "pending", videoUrl: null,
      audioStatus: "pending", audioUrl: null,
    };
    onUpdate({ scenes: [...workspace.scenes, newScene] });
  }

  function deleteScene(id: string) {
    const filtered = workspace.scenes.filter((s) => s.id !== id);
    filtered.forEach((s, i) => { s.order = i; });
    onUpdate({ scenes: filtered });
  }

  function startEdit(scene: VideobookScene) {
    setEditingId(scene.id);
    setEditTitle(scene.title);
    setEditPrompt(scene.scenePrompt);
  }

  function saveEdit(id: string) {
    const scenes = workspace.scenes.map((s) =>
      s.id === id ? { ...s, title: editTitle, scenePrompt: editPrompt } : s
    );
    onUpdate({ scenes });
    setEditingId(null);
  }

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <h3 style={{ color: "#c5a45d", margin: 0 }}>场景列表 ({workspace.scenes.length})</h3>
        <button type="button" style={addBtnStyle} onClick={addScene}>
          <Plus size={14} /> 添加场景
        </button>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {workspace.scenes.map((scene) => (
          <div key={scene.id} style={{
            background: "#1a1a2e", borderRadius: 6, padding: 10,
            border: "1px solid #2a2a4a",
          }}>
            {editingId === scene.id ? (
              <div>
                <input value={editTitle} onChange={(e) => setEditTitle(e.target.value)}
                  style={inputStyle} placeholder="场景标题" />
                <textarea value={editPrompt} onChange={(e) => setEditPrompt(e.target.value)}
                  style={{ ...inputStyle, height: 80, resize: "vertical", marginTop: 6 }}
                  placeholder="场景描述 / Prompt" />
                <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                  <button type="button" style={saveBtnStyle} onClick={() => saveEdit(scene.id)}>保存</button>
                  <button type="button" style={cancelBtnStyle} onClick={() => setEditingId(null)}>取消</button>
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <GripVertical size={14} color="#555" />
                <span style={{ color: "#c5a45d", fontWeight: 600, minWidth: 80 }}>#{scene.order + 1}</span>
                <div style={{ flex: 1, cursor: "pointer" }} onClick={() => startEdit(scene)}>
                  <div style={{ color: "#ddd", fontWeight: 500 }}>{scene.title}</div>
                  <div style={{ color: "#888", fontSize: 11 }}>{scene.scenePrompt.slice(0, 80)}{scene.scenePrompt.length > 80 ? "..." : ""}</div>
                </div>
                <button type="button" style={delBtnStyle} onClick={() => deleteScene(scene.id)}>
                  <Trash2 size={12} />
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  width: "100%", background: "#0d0d1a", color: "#ddd",
  border: "1px solid #2a2a4a", borderRadius: 4, padding: "6px 10px", fontSize: 13,
};

const addBtnStyle: React.CSSProperties = {
  padding: "6px 14px", background: "#c5a45d", color: "#0d0d1a",
  border: "none", borderRadius: 4, cursor: "pointer", fontSize: 12,
  display: "inline-flex", alignItems: "center", gap: 4,
};

const saveBtnStyle: React.CSSProperties = {
  padding: "4px 12px", background: "#c5a45d", color: "#0d0d1a",
  border: "none", borderRadius: 4, cursor: "pointer", fontSize: 12,
};

const cancelBtnStyle: React.CSSProperties = {
  padding: "4px 12px", background: "transparent", color: "#888",
  border: "1px solid #555", borderRadius: 4, cursor: "pointer", fontSize: 12,
};

const delBtnStyle: React.CSSProperties = {
  padding: 4, background: "transparent", color: "#ef4444",
  border: "none", cursor: "pointer",
};
