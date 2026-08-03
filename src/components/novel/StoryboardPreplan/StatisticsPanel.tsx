import { FileText, Users, Camera, BarChart3 } from "lucide-react";
import type { NovelStoryboard, NovelCharacter } from "../../../types/novel";

interface StatisticsPanelProps {
  storyboards: NovelStoryboard[];
  characters: NovelCharacter[];
  chapters: Array<{ id: string }>;
}

export default function StatisticsPanel({ storyboards, characters, chapters }: StatisticsPanelProps) {
  const totalScenes = storyboards.reduce((sum, sb) => sum + sb.scenes.length, 0);
  const totalShots = storyboards.reduce(
    (sum, sb) => sum + sb.scenes.reduce((s, sc) => s + (sc.estimatedShots ?? 1), 0),
    0
  );
  const completionRate = chapters.length > 0
    ? Math.round((storyboards.length / chapters.length) * 100)
    : 0;

  const characterStats = characters.map((char) => {
    const appearances = storyboards.reduce((sum, sb) =>
      sum + sb.scenes.filter(sc =>
        sc.characterEntries.some(e => e.characterId === char.id)
      ).length, 0
    );
    return { name: char.name, appearances };
  }).filter(c => c.appearances > 0);

  return (
    <div style={containerStyle}>
      <div className="storyboard-stat-item" style={statItemStyle}>
        <FileText size={14} color="#c5a45d" />
        <span style={statLabelStyle}>场景总数</span>
        <span style={statValueStyle}>{totalScenes}</span>
      </div>
      <div style={dividerStyle} />
      <div className="storyboard-stat-item" style={statItemStyle}>
        <Camera size={14} color="#c5a45d" />
        <span style={statLabelStyle}>镜头总数</span>
        <span style={statValueStyle}>{totalShots}</span>
      </div>
      <div style={dividerStyle} />
      <div className="storyboard-stat-item" style={statItemStyle}>
        <BarChart3 size={14} color="#c5a45d" />
        <span style={statLabelStyle}>完成度</span>
        <span style={statValueStyle}>{completionRate}%</span>
      </div>
      <div style={dividerStyle} />
      <div className="storyboard-stat-item" style={statItemStyle}>
        <Users size={14} color="#c5a45d" />
        <span style={statLabelStyle}>角色出场</span>
        <span style={statValueStyle}>{characterStats.length}</span>
      </div>
    </div>
  );
}

const containerStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 16,
  padding: "12px 16px",
  background: "rgba(9,9,8,0.6)",
  borderBottom: "1px solid rgba(197,164,93,0.1)",
  flexShrink: 0,
};

const statItemStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  padding: "4px 8px",
  borderRadius: 4,
  transition: "background 0.2s ease",
};

const statLabelStyle: React.CSSProperties = {
  color: "rgba(236,230,210,0.65)",
  fontSize: 12,
};

const statValueStyle: React.CSSProperties = {
  color: "#c5a45d",
  fontSize: 13,
  fontWeight: 600,
};

const dividerStyle: React.CSSProperties = {
  width: 1,
  height: 20,
  background: "rgba(197,164,93,0.1)",
};
