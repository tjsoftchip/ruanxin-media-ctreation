import { useState } from "react";
import { Trash2, Eye, GripVertical } from "lucide-react";
import type { NovelStoryboardScene, NovelCharacter } from "../../../types/novel";

interface SceneCardProps {
  scene: NovelStoryboardScene;
  currentChapterId: string;
  characters: NovelCharacter[];
  isSelectMode: boolean;
  isSelected: boolean;
  onToggleSelect: () => void;
  onOpenDetail: () => void;
  onDelete: () => void;
  onUpdate: (updates: Partial<NovelStoryboardScene>) => void;
}

export default function SceneCard({
  scene,
  currentChapterId,
  characters,
  isSelectMode,
  isSelected,
  onToggleSelect,
  onOpenDetail,
  onDelete,
  onUpdate,
}: SceneCardProps) {
  const [isDragging, setIsDragging] = useState(false);
  const sceneCharacters = scene.characterEntries
    .map((entry) => characters.find((c) => c.id === entry.characterId))
    .filter(Boolean);

  const handleDragStart = (e: React.DragEvent) => {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("sceneId", scene.id);
    e.dataTransfer.setData("chapterId", currentChapterId);
    setIsDragging(true);
  };

  const handleDragEnd = () => {
    setIsDragging(false);
  };

  return (
    <div
      draggable
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      className="storyboard-scene-card"
      style={{
        ...cardStyle,
        ...(isSelected ? selectedStyle : {}),
        ...(isDragging ? draggingStyle : {}),
      }}
    >
      {isSelectMode && (
        <div style={checkboxStyle} onClick={onToggleSelect}>
          <div style={isSelected ? checkedBoxStyle : uncheckedBoxStyle}>
            {isSelected && "✓"}
          </div>
        </div>
      )}

      <div style={dragHandleStyle}>
        <GripVertical size={12} color="rgba(197,164,93,0.3)" />
      </div>

      <div style={{ ...contentStyle, marginTop: isSelectMode ? 20 : 0 }}>
        <div style={titleRowStyle}>
          <input
            value={scene.title}
            onChange={(e) => onUpdate({ title: e.target.value })}
            style={titleInputStyle}
            placeholder="场景标题"
            onClick={(e) => e.stopPropagation()}
          />
          <span style={shotCountStyle}>
            🎬 {scene.estimatedShots ?? 1}
          </span>
        </div>

        <p style={descriptionStyle}>
          {scene.description || "点击查看详情添加描述..."}
        </p>

        {sceneCharacters.length > 0 && (
          <div style={charactersStyle}>
            {sceneCharacters.slice(0, 3).map((char) => (
              <span key={char!.id} style={characterTagStyle}>
                {char!.name}
              </span>
            ))}
            {sceneCharacters.length > 3 && (
              <span style={moreTagStyle}>+{sceneCharacters.length - 3}</span>
            )}
          </div>
        )}
      </div>

      <div style={actionsStyle}>
        <button onClick={onOpenDetail} className="storyboard-action-btn" style={actionButtonStyle} title="查看详情">
          <Eye size={12} />
        </button>
        <button onClick={onDelete} className="storyboard-delete-btn" style={deleteButtonStyle} title="删除场景">
          <Trash2 size={12} />
        </button>
      </div>
    </div>
  );
}

const cardStyle: React.CSSProperties = {
  position: "relative",
  display: "flex",
  flexDirection: "column",
  padding: 12,
  background: "rgba(197,164,93,0.03)",
  borderRadius: 6,
  border: "1px solid rgba(197,164,93,0.1)",
  cursor: "pointer",
  transition: "all 0.2s ease",
};

const selectedStyle: React.CSSProperties = {
  borderColor: "rgba(197,164,93,0.3)",
  background: "rgba(197,164,93,0.08)",
};

const checkboxStyle: React.CSSProperties = {
  position: "absolute",
  top: 8,
  left: 8,
  cursor: "pointer",
};

const checkedBoxStyle: React.CSSProperties = {
  width: 16,
  height: 16,
  borderRadius: 3,
  background: "#c5a45d",
  color: "#000",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  fontSize: 10,
  fontWeight: "bold",
};

const uncheckedBoxStyle: React.CSSProperties = {
  width: 16,
  height: 16,
  borderRadius: 3,
  border: "1px solid rgba(197,164,93,0.3)",
  background: "transparent",
};

const dragHandleStyle: React.CSSProperties = {
  position: "absolute",
  top: 8,
  right: 8,
  cursor: "grab",
};

const contentStyle: React.CSSProperties = {
  flex: 1,
};

const titleRowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  marginBottom: 6,
};

const titleInputStyle: React.CSSProperties = {
  flex: 1,
  padding: "4px 6px",
  background: "rgba(9,9,8,0.5)",
  border: "1px solid rgba(197,164,93,0.1)",
  borderRadius: 3,
  color: "#ece6d2",
  fontSize: 12,
  fontFamily: "inherit",
  outline: "none",
};

const shotCountStyle: React.CSSProperties = {
  color: "rgba(197,164,93,0.6)",
  fontSize: 11,
  flexShrink: 0,
};

const descriptionStyle: React.CSSProperties = {
  margin: 0,
  padding: 0,
  color: "rgba(236,230,210,0.65)",
  fontSize: 11,
  lineHeight: 1.4,
  display: "-webkit-box",
  WebkitLineClamp: 2,
  WebkitBoxOrient: "vertical",
  overflow: "hidden",
};

const charactersStyle: React.CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: 4,
  marginTop: 8,
};

const characterTagStyle: React.CSSProperties = {
  padding: "2px 6px",
  background: "rgba(197,164,93,0.1)",
  borderRadius: 3,
  color: "#c5a45d",
  fontSize: 10,
};

const moreTagStyle: React.CSSProperties = {
  padding: "2px 6px",
  background: "rgba(197,164,93,0.05)",
  borderRadius: 3,
  color: "rgba(197,164,93,0.5)",
  fontSize: 10,
};

const actionsStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "flex-end",
  gap: 4,
  marginTop: 8,
  paddingTop: 8,
  borderTop: "1px solid rgba(197,164,93,0.08)",
};

const actionButtonStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  padding: "4px 6px",
  background: "rgba(197,164,93,0.08)",
  border: "1px solid rgba(197,164,93,0.15)",
  borderRadius: 3,
  color: "#c5a45d",
  fontSize: 10,
  cursor: "pointer",
  fontFamily: "inherit",
  transition: "all 0.2s ease",
};

const deleteButtonStyle: React.CSSProperties = {
  ...actionButtonStyle,
  background: "rgba(200,80,60,0.08)",
  borderColor: "rgba(200,80,60,0.25)",
  color: "rgba(200,80,60,0.8)",
};

const draggingStyle: React.CSSProperties = {
  opacity: 0.5,
  transform: "rotate(2deg)",
};
