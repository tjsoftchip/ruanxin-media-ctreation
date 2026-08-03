import { Trash2, Move, Sparkles, CheckSquare, Loader2 } from "lucide-react";

interface OperationBarProps {
  selectedScenes: Set<string>;
  isSelectMode: boolean;
  onToggleSelectMode: () => void;
  onBatchDelete: () => void;
  onBatchMove: () => void;
  onAIGenerateAll: () => void;
  generating: string | null;
}

export default function OperationBar({
  selectedScenes,
  isSelectMode,
  onToggleSelectMode,
  onBatchDelete,
  onBatchMove,
  onAIGenerateAll,
  generating,
}: OperationBarProps) {
  const hasSelection = selectedScenes.size > 0;

  return (
    <div style={containerStyle}>
      <div style={leftSectionStyle}>
        <button
          onClick={onToggleSelectMode}
          className="storyboard-toolbar-btn"
          style={isSelectMode ? activeButtonStyle : buttonStyle}
        >
          <CheckSquare size={14} />
          {isSelectMode ? "退出选择" : "批量选择"}
        </button>
        
        {isSelectMode && hasSelection && (
          <>
            <button onClick={onBatchDelete} className="storyboard-toolbar-danger" style={dangerButtonStyle}>
              <Trash2 size={14} />
              删除选中 ({selectedScenes.size})
            </button>
            <button onClick={onBatchMove} className="storyboard-toolbar-btn" style={buttonStyle}>
              <Move size={14} />
              移动选中
            </button>
          </>
        )}
      </div>
      
      <div style={rightSectionStyle}>
        <button
          onClick={onAIGenerateAll}
          disabled={generating !== null}
          className="storyboard-toolbar-primary"
          style={primaryButtonStyle}
        >
          {generating ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
          {generating ? "生成中..." : "AI 全局生成"}
        </button>
      </div>
    </div>
  );
}

const containerStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  padding: "8px 16px",
  background: "rgba(9,9,8,0.4)",
  borderBottom: "1px solid rgba(197,164,93,0.1)",
  flexShrink: 0,
};

const leftSectionStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
};

const rightSectionStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
};

const buttonStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  padding: "6px 12px",
  background: "rgba(197,164,93,0.08)",
  border: "1px solid rgba(197,164,93,0.15)",
  borderRadius: 4,
  color: "#c5a45d",
  fontSize: 12,
  cursor: "pointer",
  fontFamily: "inherit",
  transition: "all 0.2s ease",
};

const activeButtonStyle: React.CSSProperties = {
  ...buttonStyle,
  background: "rgba(197,164,93,0.15)",
  borderColor: "rgba(197,164,93,0.3)",
};

const dangerButtonStyle: React.CSSProperties = {
  ...buttonStyle,
  background: "rgba(200,80,60,0.08)",
  borderColor: "rgba(200,80,60,0.25)",
  color: "rgba(200,80,60,0.8)",
};

const primaryButtonStyle: React.CSSProperties = {
  ...buttonStyle,
  background: "rgba(197,164,93,0.1)",
  borderColor: "rgba(197,164,93,0.2)",
};
