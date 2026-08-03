import React from "react";
import { ChevronDown, ChevronRight, Plus, Sparkles, Loader2 } from "lucide-react";
import type { NovelChapter, NovelStoryboard } from "../../../types/novel";

interface ChapterColumnProps {
  chapter: NovelChapter;
  storyboard: NovelStoryboard | null;
  isExpanded: boolean;
  onToggle: () => void;
  onGenerate: () => void;
  onAddScene: () => void;
  generating: boolean;
  children?: React.ReactNode;
}

export default function ChapterColumn({ chapter, storyboard, isExpanded, onToggle, onGenerate, onAddScene, generating, children }: ChapterColumnProps) {
  const btnSmall: React.CSSProperties = {
    display: "inline-flex", alignItems: "center", gap: 3,
    padding: "6px 10px", background: "rgba(197,164,93,0.08)", border: "1px solid rgba(197,164,93,0.15)",
    borderRadius: 4, color: "#c5a45d", fontSize: 12, cursor: "pointer", fontFamily: "inherit",
    minHeight: 28,
  };

  return (
    <div style={{
      background: "rgba(9,9,8,0.4)", borderRadius: 8,
      border: "1px solid rgba(197,164,93,0.08)", overflow: "hidden",
    }}>
      <div
        onClick={onToggle}
        style={{
          display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap",
          padding: "12px 14px", cursor: "pointer",
          background: isExpanded ? "rgba(197,164,93,0.04)" : "transparent",
          minHeight: 40,
        }}
      >
        {isExpanded ? <ChevronDown size={13} color="#c5a45d" /> : <ChevronRight size={13} color="rgba(197,164,93,0.4)" />}
        <span style={{
          color: "#f2ead5", fontSize: 13, fontWeight: 500,
          flex: "1 1 auto", minWidth: 60, overflow: "hidden",
          textOverflow: "ellipsis", whiteSpace: "nowrap",
        }}>
          {chapter.title || `第 ${chapter.order + 1} 章`}
        </span>
        <div style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0, flexWrap: "wrap" }}>
          {storyboard && (
            <span style={{ color: "rgba(197,164,93,0.4)", fontSize: 11, whiteSpace: "nowrap" }}>
              {storyboard.scenes.length} 场景 · {storyboard.scenes.reduce((s, sc) => s + (sc.estimatedShots ?? 1), 0)} 镜头
            </span>
          )}
          {!storyboard && (
            <button
              onClick={(e) => { e.stopPropagation(); onGenerate(); }}
              disabled={generating}
              style={btnSmall}
            >
              {generating ? <Loader2 size={10} className="spin" /> : <Sparkles size={10} />}
              {generating ? "分析中..." : "AI 分析"}
            </button>
          )}
          {storyboard && (
            <button onClick={(e) => { e.stopPropagation(); onAddScene(); }} style={btnSmall}>
              <Plus size={10} />添加场景
            </button>
          )}
        </div>
      </div>
      {isExpanded && children}
    </div>
  );
}