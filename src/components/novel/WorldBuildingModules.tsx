// ============================================================
// 世界观构建 — 模块化系统
// 用户自由勾选需要的模块，类型选择作为快捷预设
// ============================================================

import React, { useState, useCallback } from "react";
import {
  Globe,
  MapPin,
  Users,
  Clock,
  Shield,
  Zap,
  Coins,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Plus,
  Trash2,
  Sparkles,
} from "lucide-react";
import type {
  NovelProject,
  Location,
  Faction,
  Timeline,
  TimelineEvent,
  RuleSystem,
  RuleLevel,
  HistoryDate,
} from "../../types/novel";
import { callLLM } from "./aiService";

// ==================== 模块定义 ====================

export type ModuleKey =
  | "power"      // 力量体系（魔法/修炼/异能）
  | "levels"     // 等级划分
  | "geography"  // 地理环境
  | "society"    // 社会制度
  | "history"    // 历史背景
  | "culture"    // 文化风俗
  | "tech"       // 科技水平
  | "economy"    // 经济体系
  | "races";     // 种族设定

export interface WorldModule {
  key: ModuleKey;
  label: string;
  icon: React.ReactNode;
  desc: string;
  fields: ModuleField[];
}

export interface ModuleField {
  key: string;
  label: string;
  type: "text" | "textarea" | "list";
  placeholder: string;
  rows?: number;
}

// 模块配置
export const WORLD_MODULES: WorldModule[] = [
  {
    key: "power",
    label: "力量体系",
    icon: <Zap size={15} />,
    desc: "魔法、修炼、异能、超能力等",
    fields: [
      { key: "name", label: "体系名称", type: "text", placeholder: "例：元素魔法、灵气修炼、异能觉醒" },
      { key: "source", label: "力量来源", type: "text", placeholder: "例：天地灵气、基因变异、精神力" },
      { key: "rules", label: "基本规则", type: "textarea", placeholder: "力量的使用规则和限制...", rows: 3 },
      { key: "limitations", label: "限制条件", type: "textarea", placeholder: "使用力量的代价和限制...", rows: 2 },
      { key: "castingMethod", label: "施展方式", type: "text", placeholder: "例：咒语、手势、意念、器具" },
    ],
  },
  {
    key: "levels",
    label: "等级划分",
    icon: <Shield size={15} />,
    desc: "修炼境界、社会阶级、军衔等",
    fields: [
      { key: "systemName", label: "体系名称", type: "text", placeholder: "例：修仙境界、军衔制度、社会阶层" },
      { key: "levels", label: "等级列表", type: "list", placeholder: "从低到高列出所有等级..." },
      { key: "promotion", label: "晋升条件", type: "textarea", placeholder: "如何从一个等级提升到下一个...", rows: 2 },
    ],
  },
  {
    key: "geography",
    label: "地理环境",
    icon: <MapPin size={15} />,
    desc: "大陆、星球、城市、区域",
    fields: [
      { key: "worldName", label: "世界名称", type: "text", placeholder: "例：天元大陆、银河联邦、东京都" },
      { key: "overview", label: "地理概述", type: "textarea", placeholder: "世界的整体地理格局...", rows: 3 },
      { key: "keyLocations", label: "重要地点", type: "list", placeholder: "列出重要的地点和特征..." },
      { key: "climate", label: "气候特征", type: "text", placeholder: "例：四季分明、永恒寒冬、热带雨林" },
    ],
  },
  {
    key: "society",
    label: "社会制度",
    icon: <Users size={15} />,
    desc: "政治体制、势力分布、阶级结构",
    fields: [
      { key: "politicalSystem", label: "政治体制", type: "text", placeholder: "例：帝制、联邦、宗门联盟、无政府" },
      { key: "majorFactions", label: "主要势力", type: "list", placeholder: "列出主要势力和特点..." },
      { key: "classStructure", label: "阶级结构", type: "textarea", placeholder: "社会的阶层划分和流动方式...", rows: 2 },
      { key: "laws", label: "重要法规", type: "textarea", placeholder: "影响故事的重要法律或规则...", rows: 2 },
    ],
  },
  {
    key: "history",
    label: "历史背景",
    icon: <Clock size={15} />,
    desc: "重大事件、朝代、纪元",
    fields: [
      { key: "era", label: "时代背景", type: "text", placeholder: "例：大唐盛世、星际历2150年、末世第三年" },
      { key: "calendarSystem", label: "历法纪年", type: "text", placeholder: "例：公元、天元历、星际标准历" },
      { key: "keyEvents", label: "重大事件", type: "list", placeholder: "列出影响当前故事的历史事件..." },
      { key: "currentSituation", label: "当前局势", type: "textarea", placeholder: "故事开始时的世界局势...", rows: 3 },
    ],
  },
  {
    key: "culture",
    label: "文化风俗",
    icon: <BookOpen size={15} />,
    desc: "语言、宗教、习俗、禁忌",
    fields: [
      { key: "language", label: "语言文字", type: "text", placeholder: "例：通用语+各族方言、古文+白话" },
      { key: "religion", label: "信仰宗教", type: "text", placeholder: "例：多神教、无神论、祖先崇拜" },
      { key: "customs", label: "重要习俗", type: "list", placeholder: "列出影响故事的风俗习惯..." },
      { key: "taboos", label: "禁忌事项", type: "textarea", placeholder: "这个世界的重要禁忌...", rows: 2 },
    ],
  },
  {
    key: "tech",
    label: "科技水平",
    icon: <Globe size={15} />,
    desc: "通讯、交通、武器、能源",
    fields: [
      { key: "era", label: "科技时代", type: "text", placeholder: "例：蒸汽朋克、赛博朋克、星际时代" },
      { key: "communication", label: "通讯方式", type: "text", placeholder: "例：传音符、量子通讯、手机" },
      { key: "transportation", label: "交通方式", type: "text", placeholder: "例：御剑飞行、星际跃迁、汽车" },
      { key: "weapons", label: "武器水平", type: "text", placeholder: "例：法器、激光枪、冷兵器" },
      { key: "energy", label: "能源类型", type: "text", placeholder: "例：灵石、核能、太阳能" },
    ],
  },
  {
    key: "economy",
    label: "经济体系",
    icon: <Coins size={15} />,
    desc: "货币、贸易、资源",
    fields: [
      { key: "currency", label: "货币体系", type: "text", placeholder: "例：灵石、金币、信用点" },
      { key: "trade", label: "贸易方式", type: "text", placeholder: "例：以物易物、星际贸易、市场经济" },
      { key: "resources", label: "重要资源", type: "list", placeholder: "列出这个世界的重要资源..." },
    ],
  },
  {
    key: "races",
    label: "种族设定",
    icon: <Users size={15} />,
    desc: "人类、精灵、兽人、AI等",
    fields: [
      { key: "mainRace", label: "主要种族", type: "text", placeholder: "例：人类、人族+妖族、纯人类+改造人" },
      { key: "raceList", label: "种族列表", type: "list", placeholder: "列出各种族和特征..." },
      { key: "raceRelations", label: "种族关系", type: "textarea", placeholder: "各种族之间的关系...", rows: 2 },
    ],
  },
];

// ==================== 类型预设 ====================

export type NovelGenre =
  | "xuanhuan"     // 玄幻
  | "xianxia"      // 仙侠
  | "wuxia"        // 武侠
  | "scifi"        // 科幻
  | "fantasy"      // 奇幻（西幻）
  | "historical"   // 历史
  | "modern"       // 现代都市
  | "romance"      // 言情
  | "mystery"      // 悬疑推理
  | "horror"       // 恐怖
  | "apocalypse"   // 末世
  | "game"         // 游戏/虚拟现实
  | "custom";      // 自定义

export interface GenrePreset {
  key: NovelGenre;
  label: string;
  desc: string;
  modules: ModuleKey[];
  powerHint?: string;
  levelHint?: string;
}

export const GENRE_PRESETS: GenrePreset[] = [
  {
    key: "xuanhuan",
    label: "玄幻",
    desc: "斗气、魔法、异界大陆",
    modules: ["power", "levels", "geography", "society", "history", "races"],
    powerHint: "例：斗气、魔法、元素之力",
    levelHint: "例：斗者→斗师→斗灵→斗王→斗皇→斗宗→斗尊→斗圣→斗帝",
  },
  {
    key: "xianxia",
    label: "仙侠",
    desc: "修仙、渡劫、仙界",
    modules: ["power", "levels", "geography", "society", "history", "culture", "races"],
    powerHint: "例：灵气、法力、道法、神通",
    levelHint: "例：炼气→筑基→金丹→元婴→化神→合体→大乘→渡劫→飞升",
  },
  {
    key: "wuxia",
    label: "武侠",
    desc: "内力、武功、江湖",
    modules: ["power", "levels", "geography", "society", "history", "culture"],
    powerHint: "例：内力、真气、轻功、点穴",
    levelHint: "例：三流→二流→一流→超一流→宗师→大宗师→武圣",
  },
  {
    key: "scifi",
    label: "科幻",
    desc: "星际、机甲、未来科技",
    modules: ["tech", "levels", "geography", "society", "history", "races", "economy"],
  },
  {
    key: "fantasy",
    label: "奇幻（西幻）",
    desc: "魔法、龙、中世纪",
    modules: ["power", "levels", "geography", "society", "history", "culture", "races"],
    powerHint: "例：元素魔法、神术、炼金术",
    levelHint: "例：魔法学徒→初级法师→中级法师→高级法师→大法师→法圣→法神",
  },
  {
    key: "historical",
    label: "历史",
    desc: "古代、朝代、史实",
    modules: ["geography", "society", "history", "culture", "economy"],
  },
  {
    key: "modern",
    label: "现代都市",
    desc: "现实背景、都市生活",
    modules: ["geography", "society"],
  },
  {
    key: "romance",
    label: "言情",
    desc: "情感、关系、生活",
    modules: ["geography", "society", "culture"],
  },
  {
    key: "mystery",
    label: "悬疑推理",
    desc: "案件、线索、推理",
    modules: ["geography", "society", "history"],
  },
  {
    key: "horror",
    label: "恐怖",
    desc: "灵异、超自然、惊悚",
    modules: ["power", "geography", "society", "history", "culture"],
    powerHint: "例：灵力、符咒、驱魔术、超自然力量",
  },
  {
    key: "apocalypse",
    label: "末世",
    desc: "废土、生存、变异",
    modules: ["power", "levels", "geography", "society", "history", "tech", "races"],
    powerHint: "例：异能觉醒、变异能力、基因强化",
  },
  {
    key: "game",
    label: "游戏/虚拟现实",
    desc: "系统、副本、升级",
    modules: ["power", "levels", "geography", "society", "tech", "races", "economy"],
    powerHint: "例：技能树、属性点、装备系统",
    levelHint: "例：Lv.1→Lv.100，或 白银→黄金→铂金→钻石→王者",
  },
  {
    key: "custom",
    label: "自定义",
    desc: "自由组合世界观模块",
    modules: [],
  },
];

// ==================== 世界观数据结构 ====================

export interface WorldData {
  [moduleKey: string]: { [fieldKey: string]: string | string[] };
}

// ==================== 辅助函数 ====================

function newId(): string {
  return `w-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function emptyHistoryDate(): HistoryDate {
  return { year: 0 };
}

// ==================== 类型预设选择器 ====================

export function GenrePresetSelector({
  selected,
  onSelect,
}: {
  selected: NovelGenre;
  onSelect: (genre: NovelGenre) => void;
}) {
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
      {GENRE_PRESETS.map((g) => (
        <button
          key={g.key}
          onClick={() => onSelect(g.key)}
          style={{
            padding: "5px 12px",
            borderRadius: 6,
            border: `1px solid ${selected === g.key ? "rgba(197,164,93,0.5)" : "rgba(197,164,93,0.15)"}`,
            background: selected === g.key ? "rgba(197,164,93,0.12)" : "transparent",
            color: selected === g.key ? "#c5a45d" : "#7a7360",
            fontSize: 12,
            cursor: "pointer",
            transition: "all 0.15s",
          }}
          title={g.desc}
        >
          {g.label}
        </button>
      ))}
    </div>
  );
}

// ==================== 模块选择器 ====================

export function ModuleSelector({
  selectedModules,
  onToggle,
}: {
  selectedModules: Set<ModuleKey>;
  onToggle: (key: ModuleKey) => void;
}) {
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
      {WORLD_MODULES.map((m) => {
        const selected = selectedModules.has(m.key);
        return (
          <button
            key={m.key}
            onClick={() => onToggle(m.key)}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 5,
              padding: "5px 12px",
              borderRadius: 6,
              border: `1px solid ${selected ? "rgba(197,164,93,0.4)" : "rgba(197,164,93,0.12)"}`,
              background: selected ? "rgba(197,164,93,0.1)" : "transparent",
              color: selected ? "#c5a45d" : "#7a7360",
              fontSize: 12,
              cursor: "pointer",
              transition: "all 0.15s",
            }}
            title={m.desc}
          >
            {m.icon}
            {m.label}
          </button>
        );
      })}
    </div>
  );
}

// ==================== 模块内容编辑器 ====================

export function ModuleContentEditor({
  module,
  data,
  onChange,
  onAIGenerate,
}: {
  module: WorldModule;
  data: { [fieldKey: string]: string | string[] };
  onChange: (fieldKey: string, value: string | string[]) => void;
  onAIGenerate?: () => void;
}) {
  const [aiLoading, setAiLoading] = useState(false);

  return (
    <div style={{
      padding: "12px 14px",
      background: "rgba(0,0,0,0.15)",
      borderRadius: 8,
      border: "1px solid rgba(197,164,93,0.08)",
    }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {module.icon}
          <span style={{ fontSize: 13, fontWeight: 600, color: "#ece6d2" }}>{module.label}</span>
          <span style={{ fontSize: 11, color: "#7a7360" }}>{module.desc}</span>
        </div>
        {onAIGenerate && (
          <button
            onClick={onAIGenerate}
            disabled={aiLoading}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 4,
              padding: "3px 10px",
              background: "rgba(197,164,93,0.1)",
              border: "1px solid rgba(197,164,93,0.2)",
              borderRadius: 4,
              color: "#c5a45d",
              fontSize: 11,
              cursor: aiLoading ? "default" : "pointer",
            }}
          >
            <Sparkles size={10} />
            {aiLoading ? "生成中..." : "AI 辅助"}
          </button>
        )}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {module.fields.map((field) => (
          <div key={field.key}>
            <label style={{ display: "block", fontSize: 11, color: "#a09880", marginBottom: 3 }}>
              {field.label}
            </label>
            {field.type === "text" && (
              <input
                type="text"
                value={(data[field.key] as string) ?? ""}
                placeholder={field.placeholder}
                onChange={(e) => onChange(field.key, e.target.value)}
                style={{
                  width: "100%",
                  padding: "6px 10px",
                  background: "rgba(9,9,8,0.5)",
                  border: "1px solid rgba(197,164,93,0.1)",
                  borderRadius: 5,
                  color: "#ece6d2",
                  fontSize: 12,
                  outline: "none",
                }}
              />
            )}
            {field.type === "textarea" && (
              <textarea
                value={(data[field.key] as string) ?? ""}
                placeholder={field.placeholder}
                rows={field.rows ?? 2}
                onChange={(e) => onChange(field.key, e.target.value)}
                style={{
                  width: "100%",
                  padding: "6px 10px",
                  background: "rgba(9,9,8,0.5)",
                  border: "1px solid rgba(197,164,93,0.1)",
                  borderRadius: 5,
                  color: "#ece6d2",
                  fontSize: 12,
                  outline: "none",
                  resize: "vertical",
                  lineHeight: 1.5,
                }}
              />
            )}
            {field.type === "list" && (
              <ListEditor
                items={Array.isArray(data[field.key]) ? (data[field.key] as string[]) : []}
                placeholder={field.placeholder}
                onChange={(items) => onChange(field.key, items)}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ==================== 列表编辑器 ====================

function ListEditor({
  items,
  placeholder,
  onChange,
}: {
  items: string[];
  placeholder: string;
  onChange: (items: string[]) => void;
}) {
  const handleAdd = () => {
    onChange([...items, ""]);
  };

  const handleChange = (idx: number, value: string) => {
    const next = [...items];
    next[idx] = value;
    onChange(next);
  };

  const handleRemove = (idx: number) => {
    onChange(items.filter((_, i) => i !== idx));
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      {items.map((item, idx) => (
        <div key={idx} style={{ display: "flex", gap: 4 }}>
          <input
            type="text"
            value={item}
            placeholder={placeholder}
            onChange={(e) => handleChange(idx, e.target.value)}
            style={{
              flex: 1,
              padding: "5px 8px",
              background: "rgba(9,9,8,0.5)",
              border: "1px solid rgba(197,164,93,0.1)",
              borderRadius: 4,
              color: "#ece6d2",
              fontSize: 12,
              outline: "none",
            }}
          />
          <button
            onClick={() => handleRemove(idx)}
            style={{
              padding: "4px 6px",
              background: "transparent",
              border: "1px solid rgba(232,80,80,0.15)",
              borderRadius: 4,
              color: "rgba(232,80,80,0.5)",
              cursor: "pointer",
            }}
          >
            <Trash2 size={11} />
          </button>
        </div>
      ))}
      <button
        onClick={handleAdd}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 4,
          padding: "4px 8px",
          background: "transparent",
          border: "1px dashed rgba(197,164,93,0.15)",
          borderRadius: 4,
          color: "#7a7360",
          fontSize: 11,
          cursor: "pointer",
          alignSelf: "flex-start",
        }}
      >
        <Plus size={10} />
        添加
      </button>
    </div>
  );
}
