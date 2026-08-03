import { useState } from "react";
import { ChevronDown, ChevronRight, Plus, Sparkles, Loader2 } from "lucide-react";
import type { NovelChapter, NovelStoryboard, NovelCharacter } from "../../../types/novel";
import SceneCard from "./SceneCard";

interface ChapterColumnProps {
  chapter: NovelChapter;
  storyboard: NovelStoryboard | null;
  characters: NovelCharacter[];
  isExpanded: boolean;
  isSelectMode: boolean;
  selectedScenes: Set<string>;
  generating: boolean;
  onToggleExpand: () => void;
  onGenerate: () => void;
  onAddScene: () => void;
  onUpdateScene: (sceneId: string, updates: any) => void;
  onDeleteScene: (sceneId: string) => void;
  onCharToggle: (sceneId: string, characterId: string) => void;
  onCostumeChange: (sceneId: string, characterId: string, costumeId: string | undefined) => void;
  onToggleSceneSelect: (sceneId: string) => void;
}

export default function ChapterColumn({
  chapter,
  storyboard,
  characters,
  isExpanded,
  isSelectMode,
  selectedScenes,
  generating,
  onToggleExpand,
  onGenerate,
  onAddScene,
  onUpdateScene,
  onDeleteScene,
  onCharToggle,
  onCostumeChange,
  onToggleSceneSelect,
}: ChapterColumnProps) {
  const [isDragOver, setIsDragOver] = useState(false);
  const sceneCount = storyboard?.scenes.length ?? 0;
  const shotCount = storyboard?.scenes.reduce((sum, sc) => sum + (sc.estimatedShots ?? 1), 0) ?? 0;

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const sceneId = e.dataTransfer.getData("sceneId");
    const sourceChapterId = e.dataTransfer.getData("chapterId");
    if (sceneId && sourceChapterId !== chapter.id) {
      // Scene move logic placeholder
    }
  };

  return (
    <div
      style={{
        ...columnStyle,
        ...(isDragOver ? dragOverStyle : {}),
      }}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Chapter header */}
      <div
        onClick={onToggleExpand}
        style={headerStyle}
      >
        {isExpanded ? (
          <ChevronDown size={13} color="#c5a45d" />
        ) : (
          <ChevronRight size={13} color="rgba(197,164,93,0.4)" />
        )}
        <span style={titleStyle}>
          {chapter.title || `第 ${chapter.order + 1} 章`}
        </span>
        <div style={statsStyle}>
          <span style={statStyle}>{sceneCount} 场景</span>
          <span style={statStyle}>{shotCount} 镜头</span>
        </div>
      </div>

      {/* Action buttons */}
      <div style={actionsStyle}>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onGenerate();
          }}
          disabled={generating}
          style={actionButtonStyle}
        >
          {generating ? (
            <Loader2 size={12} className="spin" />
          ) : (
            <Sparkles size={12} />
          )}
          {generating ? "分析中..." : "AI 生成"}
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onAddScene();
          }}
          style={actionButtonStyle}
        >
          <Plus size={12} />
          添加场景
        </button>
      </div>

      {/* Scene list */}
      {isExpanded && storyboard && (
        <div style={scenesContainerStyle}>
          {storyboard.scenes.map((scene) => (
            <SceneCard
              key={scene.id}
              scene={scene}
              characters={characters}
              isSelectMode={isSelectMode}
              isSelected={selectedScenes.has(scene.id)}
              onToggleSelect={() => onToggleSceneSelect(scene.id)}
              onDelete={() => onDeleteScene(scene.id)}
              onUpdate={(updates) => onUpdateScene(scene.id, updates)}
              onCharToggle={(characterId) => onCharToggle(scene.id, characterId)}
              onCostumeChange={(characterId, costumeId) => onCostumeChange(scene.id, characterId, costumeId)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

const columnStyle: React.CSSProperties = {
  minWidth: 280,
  maxWidth: 280,
  background: "rgba(9,9,8,0.4)",
  borderRadius: 8,
  border: "1px solid rgba(197,164,93,0.08)",
  display: "flex",
  flexDirection: "column",
  flexShrink: 0,
};

const dragOverStyle: React.CSSProperties = {
  borderColor: "rgba(197,164,93,0.3)",
  background: "rgba(197,164,93,0.05)",
};

const headerStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "12px 14px",
  cursor: "pointer",
  borderBottom: "1px solid rgba(197,164,93,0.08)",
};

const titleStyle: React.CSSProperties = {
  color: "#f2ead5",
  fontSize: 13,
  fontWeight: 500,
  flex: "1 1 auto",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};

const statsStyle: React.CSSProperties = {
  display: "flex",
  gap: 8,
  flexShrink: 0,
};

const statStyle: React.CSSProperties = {
  color: "rgba(197,164,93,0.4)",
  fontSize: 11,
};

const actionsStyle: React.CSSProperties = {
  display: "flex",
  gap: 8,
  padding: "8px 14px",
  borderBottom: "1px solid rgba(197,164,93,0.08)",
};

const actionButtonStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 4,
  padding: "4px 8px",
  background: "rgba(197,164,93,0.08)",
  border: "1px solid rgba(197,164,93,0.15)",
  borderRadius: 4,
  color: "#c5a45d",
  fontSize: 11,
  cursor: "pointer",
  fontFamily: "inherit",
};

const scenesContainerStyle: React.CSSProperties = {
  flex: 1,
  overflowY: "auto",
  padding: 8,
  display: "flex",
  flexDirection: "column",
  gap: 8,
  maxHeight: 400,
};
