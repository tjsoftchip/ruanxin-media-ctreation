import { useState, useEffect } from "react";
import { X, Save, Loader2 } from "lucide-react";
import type { NovelStoryboardScene, NovelCharacter } from "../../../types/novel";

interface SceneDetailSidebarProps {
  scene: NovelStoryboardScene | null;
  characters: NovelCharacter[];
  isOpen: boolean;
  onClose: () => void;
  onSave: (sceneId: string, updates: Partial<NovelStoryboardScene>) => void;
}

export default function SceneDetailSidebar({
  scene,
  characters,
  isOpen,
  onClose,
  onSave,
}: SceneDetailSidebarProps) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [estimatedShots, setEstimatedShots] = useState(1);
  const [selectedCharacters, setSelectedCharacters] = useState<string[]>([]);
  const [costumeMap, setCostumeMap] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (scene) {
      setTitle(scene.title);
      setDescription(scene.description);
      setEstimatedShots(scene.estimatedShots ?? 1);
      setSelectedCharacters(scene.characterEntries.map((e) => e.characterId));
      const newCostumeMap: Record<string, string> = {};
      scene.characterEntries.forEach((e) => {
        if (e.costumeId) newCostumeMap[e.characterId] = e.costumeId;
      });
      setCostumeMap(newCostumeMap);
    }
  }, [scene]);

  const handleSave = async () => {
    if (!scene) return;
    setSaving(true);

    const updates: Partial<NovelStoryboardScene> = {
      title,
      description,
      estimatedShots,
      characterEntries: selectedCharacters.map((charId) => ({
        characterId: charId,
        costumeId: costumeMap[charId],
      })),
    };

    onSave(scene.id, updates);
    setSaving(false);
    onClose();
  };

  const handleCharacterToggle = (characterId: string) => {
    setSelectedCharacters((prev) =>
      prev.includes(characterId)
        ? prev.filter((id) => id !== characterId)
        : [...prev, characterId]
    );
  };

  if (!isOpen || !scene) return null;

  return (
    <>
      {/* 背景遮罩 */}
      <div style={overlayStyle} onClick={onClose} />

      {/* 侧边栏 */}
      <div style={sidebarStyle}>
        {/* 头部 */}
        <div style={headerStyle}>
          <h3 style={titleStyle}>场景详情</h3>
          <button onClick={onClose} className="storyboard-close-btn" style={closeButtonStyle}>
            <X size={18} />
          </button>
        </div>

        {/* 内容 */}
        <div style={contentStyle}>
          {/* 标题 */}
          <div style={fieldStyle}>
            <label style={labelStyle}>场景标题</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              style={inputStyle}
              placeholder="输入场景标题"
            />
          </div>

          {/* 镜头数 */}
          <div style={fieldStyle}>
            <label style={labelStyle}>预估镜头数</label>
            <input
              type="number"
              value={estimatedShots}
              onChange={(e) => setEstimatedShots(Math.max(1, parseInt(e.target.value) || 1))}
              style={{ ...inputStyle, width: 80 }}
              min={1}
            />
          </div>

          {/* 描述 */}
          <div style={fieldStyle}>
            <label style={labelStyle}>场景描述</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              style={textareaStyle}
              placeholder="描述场景的视觉信息、氛围、镜头方向等..."
              rows={6}
            />
          </div>

          {/* 出场角色 */}
          <div style={fieldStyle}>
            <label style={labelStyle}>出场角色</label>
            <div style={charactersContainerStyle}>
              {characters.map((char) => {
                const isSelected = selectedCharacters.includes(char.id);
                return (
                  <div
                    key={char.id}
                    onClick={() => handleCharacterToggle(char.id)}
                    className="storyboard-character-tag"
                    style={isSelected ? selectedCharacterStyle : characterStyle}
                  >
                    <span>{char.name}</span>
                    {isSelected && (char.costumes ?? []).length > 0 && (
                      <select
                        value={costumeMap[char.id] ?? ""}
                        onChange={(e) => {
                          e.stopPropagation();
                          setCostumeMap((prev) => ({
                            ...prev,
                            [char.id]: e.target.value,
                          }));
                        }}
                        onClick={(e) => e.stopPropagation()}
                        style={costumeSelectStyle}
                      >
                        <option value="">默认服装</option>
                        {(char.costumes ?? []).map((costume) => (
                          <option key={costume.id} value={costume.id}>
                            {costume.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* 底部操作 */}
        <div style={footerStyle}>
          <button onClick={onClose} className="storyboard-cancel-btn" style={cancelButtonStyle}>
            取消
          </button>
          <button onClick={handleSave} disabled={saving} className="storyboard-save-btn" style={saveButtonStyle}>
            {saving ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
            {saving ? "保存中..." : "保存修改"}
          </button>
        </div>
      </div>
    </>
  );
}

const overlayStyle: React.CSSProperties = {
  position: "fixed",
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  background: "rgba(0,0,0,0.5)",
  zIndex: 999,
};

const sidebarStyle: React.CSSProperties = {
  position: "fixed",
  top: 0,
  right: 0,
  width: 400,
  height: "100vh",
  background: "rgba(15,15,14,0.98)",
  borderLeft: "1px solid rgba(197,164,93,0.1)",
  display: "flex",
  flexDirection: "column",
  zIndex: 1000,
};

const headerStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  padding: "16px 20px",
  borderBottom: "1px solid rgba(197,164,93,0.1)",
};

const titleStyle: React.CSSProperties = {
  margin: 0,
  color: "#c5a45d",
  fontSize: 16,
  fontWeight: 600,
};

const closeButtonStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 4,
  background: "transparent",
  border: "none",
  color: "rgba(236,230,210,0.65)",
  cursor: "pointer",
  borderRadius: 4,
  transition: "all 0.2s ease",
};

const contentStyle: React.CSSProperties = {
  flex: 1,
  overflowY: "auto",
  padding: 20,
  display: "flex",
  flexDirection: "column",
  gap: 20,
  scrollBehavior: "smooth",
};

const fieldStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 8,
};

const labelStyle: React.CSSProperties = {
  color: "rgba(236,230,210,0.65)",
  fontSize: 12,
  fontWeight: 500,
};

const inputStyle: React.CSSProperties = {
  padding: "8px 12px",
  background: "rgba(9,9,8,0.5)",
  border: "1px solid rgba(197,164,93,0.1)",
  borderRadius: 4,
  color: "#ece6d2",
  fontSize: 13,
  fontFamily: "inherit",
  outline: "none",
};

const textareaStyle: React.CSSProperties = {
  ...inputStyle,
  minHeight: 120,
  resize: "vertical",
};

const charactersContainerStyle: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: 8,
};

const characterStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  padding: "6px 12px",
  background: "rgba(197,164,93,0.08)",
  border: "1px solid rgba(197,164,93,0.15)",
  borderRadius: 4,
  color: "rgba(236,230,210,0.65)",
  fontSize: 12,
  cursor: "pointer",
  transition: "all 0.2s ease",
};

const selectedCharacterStyle: React.CSSProperties = {
  ...characterStyle,
  background: "rgba(197,164,93,0.15)",
  borderColor: "rgba(197,164,93,0.3)",
  color: "#c5a45d",
};

const costumeSelectStyle: React.CSSProperties = {
  padding: "2px 6px",
  background: "rgba(197,164,93,0.1)",
  border: "1px solid rgba(197,164,93,0.2)",
  borderRadius: 3,
  color: "#c5a45d",
  fontSize: 11,
  fontFamily: "inherit",
  cursor: "pointer",
};

const footerStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "flex-end",
  gap: 12,
  padding: "16px 20px",
  borderTop: "1px solid rgba(197,164,93,0.1)",
};

const cancelButtonStyle: React.CSSProperties = {
  padding: "8px 16px",
  background: "transparent",
  border: "1px solid rgba(197,164,93,0.2)",
  borderRadius: 4,
  color: "rgba(236,230,210,0.65)",
  fontSize: 13,
  cursor: "pointer",
  fontFamily: "inherit",
  transition: "all 0.2s ease",
};

const saveButtonStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  padding: "8px 16px",
  background: "rgba(197,164,93,0.1)",
  border: "1px solid rgba(197,164,93,0.2)",
  borderRadius: 4,
  color: "#c5a45d",
  fontSize: 13,
  cursor: "pointer",
  fontFamily: "inherit",
  transition: "all 0.2s ease",
};
