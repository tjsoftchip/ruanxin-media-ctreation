import React from "react";
import { Trash2, Check } from "lucide-react";
import type { NovelStoryboardScene, NovelCharacter } from "../../../types/novel";

interface SceneCardProps {
  scene: NovelStoryboardScene;
  characters: NovelCharacter[];
  onUpdate: (updates: Partial<NovelStoryboardScene>) => void;
  onDelete: () => void;
  onCharToggle: (characterId: string) => void;
  onCostumeChange: (characterId: string, costumeId: string | undefined) => void;
  isSelected?: boolean;
  isSelectMode?: boolean;
  onToggleSelect?: () => void;
}

const inputStyle: React.CSSProperties = {
  padding: "6px 8px", background: "rgba(9,9,8,0.5)", border: "1px solid rgba(197,164,93,0.1)",
  borderRadius: 4, color: "#ece6d2", fontSize: 12, fontFamily: "inherit", outline: "none",
};

const btnSmallDanger: React.CSSProperties = {
  display: "inline-flex", alignItems: "center",
  padding: "4px 8px", background: "rgba(200,80,60,0.08)", border: "1px solid rgba(200,80,60,0.25)",
  borderRadius: 4, color: "rgba(200,80,60,0.8)", fontSize: 11, cursor: "pointer", fontFamily: "inherit",
};

export default function SceneCard({ scene, characters, onUpdate, onDelete, onCharToggle, onCostumeChange, isSelected, isSelectMode, onToggleSelect }: SceneCardProps) {
  return (
    <div style={{
      margin: "0 12px 20px", padding: 20,
      background: isSelected ? "rgba(197,164,93,0.08)" : "rgba(197,164,93,0.03)",
      borderRadius: 6,
      border: `1px solid ${isSelected ? "rgba(197,164,93,0.3)" : "rgba(197,164,93,0.1)"}`,
      minHeight: 300,
      cursor: isSelectMode ? "pointer" : undefined,
    }}
      onClick={isSelectMode ? onToggleSelect : undefined}
    >
      <div style={{ display: "flex", gap: 8, marginBottom: 8, alignItems: "center" }}>
        {isSelectMode && (
          <div style={{
            width: 18, height: 18, borderRadius: 3,
            background: isSelected ? "rgba(197,164,93,0.3)" : "rgba(197,164,93,0.1)",
            border: `1px solid ${isSelected ? "rgba(197,164,93,0.5)" : "rgba(197,164,93,0.2)"}`,
            display: "flex", alignItems: "center", justifyContent: "center",
            flexShrink: 0,
          }}>
            {isSelected && <Check size={12} color="#c5a45d" />}
          </div>
        )}
        <input
          value={scene.title}
          onChange={(e) => onUpdate({ title: e.target.value })}
          style={inputStyle}
          placeholder="场景标题"
          onClick={(e) => e.stopPropagation()}
        />
        <input
          type="number"
          value={scene.estimatedShots}
          onChange={(e) => onUpdate({ estimatedShots: Math.max(1, parseInt(e.target.value) || 1) })}
          style={{ ...inputStyle, width: 60, textAlign: "center" }}
          title="预估镜头数"
          min={1}
          onClick={(e) => e.stopPropagation()}
        />
        {!isSelectMode && (
          <button onClick={onDelete} style={btnSmallDanger}>
            <Trash2 size={12} />
          </button>
        )}
      </div>
      <textarea
        value={scene.description}
        onChange={(e) => onUpdate({ description: e.target.value })}
        style={{ ...inputStyle, width: "100%", minHeight: 60, resize: "vertical", marginBottom: 10 }}
        placeholder="场景描述（视觉信息、氛围、镜头方向等）"
      />
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {characters.map((c) => {
          const entry = scene.characterEntries.find((e) => e.characterId === c.id);
          const selected = !!entry;
          return (
            <div key={c.id} style={{
              display: "flex", alignItems: "center", gap: 3,
              padding: "4px 10px", borderRadius: 4, fontSize: 12, cursor: "pointer",
              background: selected ? "rgba(197,164,93,0.15)" : "rgba(197,164,93,0.08)",
              border: `1px solid ${selected ? "rgba(197,164,93,0.35)" : "rgba(197,164,93,0.18)"}`,
              color: selected ? "#c5a45d" : "rgba(236,230,210,0.65)",
            }}
              onClick={() => onCharToggle(c.id)}
            >
              <span>{c.name}</span>
              {selected && (c.costumes ?? []).length > 0 && (
                <select
                  value={entry?.costumeId ?? ""}
                  onChange={(e) => { e.stopPropagation(); onCostumeChange(c.id, e.target.value || undefined); }}
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    background: "rgba(197,164,93,0.1)",
                    border: "1px solid rgba(197,164,93,0.2)",
                    borderRadius: 4,
                    color: "#c5a45d",
                    fontSize: 12,
                    padding: "2px 6px",
                    minHeight: 32,
                    maxWidth: 100,
                    cursor: "pointer", fontFamily: "inherit",
                  }}
                >
                  <option value="">默认</option>
                  {(c.costumes ?? []).map((co) => (
                    <option key={co.id} value={co.id}>{co.name}</option>
                  ))}
                </select>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}