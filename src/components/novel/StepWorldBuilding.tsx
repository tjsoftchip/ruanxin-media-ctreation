// ============================================================
// Step 1 — 世界观构建（完整版）
// 包含：世界观、地点、势力、时间线、规则体系
// ============================================================

import React, { useState, useCallback, useMemo } from "react";
import {
  Globe,
  MapPin,
  Users,
  Clock,
  Shield,
  Plus,
  Trash2,
  ChevronDown,
  ChevronRight,
  X,
  Sparkles,
  Loader2,
} from "lucide-react";
import { callLLM } from "./aiService";
import type {
  NovelProject,
  WorldView,
  MagicSystem,
  TechnologyLevel,
  WorldHistory,
  HistoryDate,
  Location,
  Faction,
  Timeline,
  TimelineEvent,
  RuleSystem,
  RuleLevel,
  RuleSystemType,
} from "../../types/novel";

// ==================== 常量 ====================

type TabKey = "worldview" | "locations" | "factions" | "timeline" | "rules";

const TABS: { key: TabKey; label: string; icon: React.ReactNode }[] = [
  { key: "worldview", label: "世界观", icon: <Globe size={16} /> },
  { key: "locations", label: "地点", icon: <MapPin size={16} /> },
  { key: "factions", label: "势力", icon: <Users size={16} /> },
  { key: "timeline", label: "时间线", icon: <Clock size={16} /> },
  { key: "rules", label: "规则体系", icon: <Shield size={16} /> },
];

const LOCATION_TYPES: { value: Location["type"]; label: string }[] = [
  { value: "city", label: "城市" },
  { value: "region", label: "地区" },
  { value: "building", label: "建筑" },
  { value: "landmark", label: "地标" },
  { value: "dungeon", label: "地下城" },
  { value: "wilderness", label: "荒野" },
  { value: "other", label: "其他" },
];

const FACTION_TYPES: { value: Faction["type"]; label: string }[] = [
  { value: "kingdom", label: "王国" },
  { value: "empire", label: "帝国" },
  { value: "sect", label: "门派" },
  { value: "guild", label: "公会" },
  { value: "family", label: "家族" },
  { value: "tribe", label: "部落" },
  { value: "organization", label: "组织" },
  { value: "alliance", label: "联盟" },
  { value: "other", label: "其他" },
];

const TIMELINE_EVENT_TYPES: { value: TimelineEvent["type"]; label: string }[] = [
  { value: "plot", label: "剧情" },
  { value: "character", label: "角色" },
  { value: "world", label: "世界" },
  { value: "faction", label: "势力" },
  { value: "battle", label: "战役" },
  { value: "discovery", label: "发现" },
  { value: "other", label: "其他" },
];

const RULE_SYSTEM_TYPES: { value: RuleSystemType; label: string }[] = [
  { value: "cultivation", label: "修炼" },
  { value: "magic", label: "魔法" },
  { value: "tech", label: "科技" },
  { value: "currency", label: "货币" },
  { value: "organization", label: "组织" },
  { value: "profession", label: "职业" },
  { value: "title", label: "称号" },
  { value: "custom", label: "自定义" },
];

// ==================== 工具函数 ====================

function newId(): string {
  return crypto.randomUUID?.() ?? Math.random().toString(36).slice(2, 11);
}

function now(): number {
  return Date.now();
}

function emptyHistoryDate(): HistoryDate {
  return { year: 0, month: undefined, day: undefined };
}

function emptyMagicSystem(): MagicSystem {
  return {
    name: "",
    description: "",
    rules: [""],
    limitations: "",
    castingMethod: "",
  };
}

function emptyTechnologyLevel(): TechnologyLevel {
  return {
    era: "",
    description: "",
    keyTechnologies: [""],
    limitations: "",
  };
}

function emptyWorldHistory(): WorldHistory {
  return {
    overview: "",
    calendarSystem: "",
    keyEvents: [],
  };
}

function emptyLocation(): Location {
  return {
    id: newId(),
    name: "",
    type: "city",
    description: "",
    geography: { terrain: "", climate: "" },
    createdAt: now(),
    updatedAt: now(),
  };
}

function emptyFaction(): Faction {
  return {
    id: newId(),
    name: "",
    type: "kingdom",
    description: "",
    ideology: "",
    createdAt: now(),
    updatedAt: now(),
  };
}

function emptyTimelineEvent(): TimelineEvent {
  return {
    id: newId(),
    date: emptyHistoryDate(),
    title: "",
    description: "",
    type: "plot",
  };
}

function emptyRuleSystem(): RuleSystem {
  return {
    id: newId(),
    type: "cultivation",
    name: "",
    description: "",
    levels: [{ name: "", description: "", order: 0 }],
    createdAt: now(),
    updatedAt: now(),
  };
}

// ==================== Props ====================

interface StepWorldBuildingProps {
  project: NovelProject;
  onUpdate: (updates: Partial<NovelProject>) => void;
  apiKey: string;
}

// ==================== 样式常量 ====================

const cardStyle: React.CSSProperties = {
  border: "1px solid rgba(197, 164, 93, 0.28)",
  borderRadius: 8,
  background: "rgba(24, 23, 19, 0.92)",
  marginBottom: 8,
  overflow: "hidden",
};

const cardHeaderStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "10px 14px",
  cursor: "pointer",
  userSelect: "none",
  borderBottom: "1px solid rgba(197, 164, 93, 0.12)",
};

const cardBodyStyle: React.CSSProperties = {
  padding: "12px 14px",
  display: "flex",
  flexDirection: "column",
  gap: 10,
};

const labelStyle: React.CSSProperties = {
  fontSize: 12,
  color: "rgba(197, 164, 93, 0.7)",
  marginBottom: 3,
  display: "block",
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  border: "1px solid rgba(197, 164, 93, 0.28)",
  background: "rgba(9, 9, 8, 0.76)",
  color: "#f2ead5",
  borderRadius: 5,
  padding: "7px 10px",
  fontSize: 13,
  lineHeight: 1.48,
};

const textareaStyle: React.CSSProperties = {
  ...inputStyle,
  resize: "vertical" as const,
  minHeight: 60,
};

const selectStyle: React.CSSProperties = {
  ...inputStyle,
  appearance: "auto" as const,
  cursor: "pointer",
};

const btnSmall: React.CSSProperties = {
  border: "1px solid rgba(197, 164, 93, 0.38)",
  background: "rgba(24, 23, 19, 0.92)",
  color: "#efe7cf",
  borderRadius: 5,
  padding: "4px 10px",
  fontSize: 12,
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  gap: 4,
  minHeight: 28,
  transition: "border-color 160ms ease, background 160ms ease",
};

const btnPrimary: React.CSSProperties = {
  ...btnSmall,
  background: "rgba(197, 164, 93, 0.15)",
  borderColor: "rgba(197, 164, 93, 0.5)",
};

const btnDanger: React.CSSProperties = {
  ...btnSmall,
  color: "#e88",
  borderColor: "rgba(238, 136, 136, 0.3)",
};

const emptyHint: React.CSSProperties = {
  textAlign: "center",
  color: "rgba(197, 164, 93, 0.4)",
  padding: "24px 12px",
  fontSize: 13,
};

const tabStyle = (active: boolean): React.CSSProperties => ({
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  padding: "8px 16px",
  fontSize: 13,
  cursor: "pointer",
  border: "none",
  borderBottom: active ? "2px solid #c5a45d" : "2px solid transparent",
  background: active ? "rgba(197, 164, 93, 0.1)" : "transparent",
  color: active ? "#e2c277" : "rgba(236, 230, 210, 0.5)",
  transition: "all 160ms ease",
  minHeight: "auto",
  borderRadius: 0,
});

const rowStyle: React.CSSProperties = {
  display: "flex",
  gap: 10,
  alignItems: "flex-start",
};

const colStyle: React.CSSProperties = {
  flex: 1,
  minWidth: 0,
};

// ==================== 可折叠卡片 ====================

interface CollapsibleCardProps {
  title: string;
  subtitle?: string;
  expanded: boolean;
  onToggle: () => void;
  onRemove?: () => void;
  children: React.ReactNode;
}

function CollapsibleCard({
  title,
  subtitle,
  expanded,
  onToggle,
  onRemove,
  children,
}: CollapsibleCardProps) {
  return (
    <div style={cardStyle}>
      <div style={cardHeaderStyle} onClick={onToggle}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flex: 1, minWidth: 0 }}>
          {expanded ? (
            <ChevronDown size={14} style={{ color: "#c5a45d", flexShrink: 0 }} />
          ) : (
            <ChevronRight size={14} style={{ color: "#c5a45d", flexShrink: 0 }} />
          )}
          <span
            style={{
              fontWeight: 600,
              fontSize: 13,
              color: "#efe7cf",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {title || "（未命名）"}
          </span>
          {subtitle && (
            <span
              style={{
                fontSize: 11,
                color: "rgba(197, 164, 93, 0.5)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {subtitle}
            </span>
          )}
        </div>
        {onRemove && (
          <button
            style={{ ...btnDanger, minHeight: 24, padding: "2px 6px" }}
            onClick={(e) => {
              e.stopPropagation();
              onRemove();
            }}
            title="删除"
          >
            <Trash2 size={12} />
          </button>
        )}
      </div>
      {expanded && <div style={cardBodyStyle}>{children}</div>}
    </div>
  );
}

// ==================== 字符串数组编辑器 ====================

interface StringListEditorProps {
  label: string;
  values: string[];
  onChange: (values: string[]) => void;
  placeholder?: string;
}

function StringListEditor({ label, values, onChange, placeholder }: StringListEditorProps) {
  return (
    <div>
      <label style={labelStyle}>{label}</label>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {values.map((v, i) => (
          <div key={i} style={{ display: "flex", gap: 4 }}>
            <input
              style={inputStyle}
              value={v}
              placeholder={placeholder ?? `#${i + 1}`}
              onChange={(e) => {
                const next = [...values];
                next[i] = e.target.value;
                onChange(next);
              }}
            />
            <button
              style={{ ...btnDanger, minHeight: 30, padding: "2px 6px" }}
              onClick={() => onChange(values.filter((_, j) => j !== i))}
              title="移除"
            >
              <X size={12} />
            </button>
          </div>
        ))}
        <button
          style={{ ...btnSmall, alignSelf: "flex-start", marginTop: 2 }}
          onClick={() => onChange([...values, ""])}
        >
          <Plus size={12} /> 添加
        </button>
      </div>
    </div>
  );
}

// ==================== 日期编辑器 ====================

interface DateEditorProps {
  date: HistoryDate;
  onChange: (date: HistoryDate) => void;
}

function DateEditor({ date, onChange }: DateEditorProps) {
  return (
    <div style={{ display: "flex", gap: 6, alignItems: "flex-end" }}>
      <div style={{ flex: 1 }}>
        <label style={labelStyle}>年</label>
        <input
          style={inputStyle}
          type="number"
          value={date.year}
          onChange={(e) => onChange({ ...date, year: Number(e.target.value) || 0 })}
        />
      </div>
      <div style={{ flex: 1 }}>
        <label style={labelStyle}>月</label>
        <input
          style={inputStyle}
          type="number"
          value={date.month ?? ""}
          placeholder="可选"
          onChange={(e) =>
            onChange({
              ...date,
              month: e.target.value ? Number(e.target.value) : undefined,
            })
          }
        />
      </div>
      <div style={{ flex: 1 }}>
        <label style={labelStyle}>日</label>
        <input
          style={inputStyle}
          type="number"
          value={date.day ?? ""}
          placeholder="可选"
          onChange={(e) =>
            onChange({
              ...date,
              day: e.target.value ? Number(e.target.value) : undefined,
            })
          }
        />
      </div>
    </div>
  );
}

// ==================== 世界观面板 ====================

interface WorldViewPanelProps {
  worldView?: WorldView;
  onUpdate: (wv: WorldView) => void;
}

function WorldViewPanel({ worldView, onUpdate }: WorldViewPanelProps) {
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    magic: true,
    tech: true,
    history: true,
  });

  const toggleSection = useCallback((key: string) => {
    setExpandedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const ensureWorldView = useCallback((): WorldView => {
    if (worldView) return worldView;
    const id = newId();
    const t = now();
    return { id, createdAt: t, updatedAt: t };
  }, [worldView]);

  const updateMagic = useCallback(
    (magic: MagicSystem) => {
      const wv = ensureWorldView();
      onUpdate({ ...wv, magicSystem: magic, updatedAt: now() });
    },
    [ensureWorldView, onUpdate]
  );

  const updateTech = useCallback(
    (tech: TechnologyLevel) => {
      const wv = ensureWorldView();
      onUpdate({ ...wv, technologyLevel: tech, updatedAt: now() });
    },
    [ensureWorldView, onUpdate]
  );

  const updateHistory = useCallback(
    (hist: WorldHistory) => {
      const wv = ensureWorldView();
      onUpdate({ ...wv, history: hist, updatedAt: now() });
    },
    [ensureWorldView, onUpdate]
  );

  const magic = worldView?.magicSystem;
  const tech = worldView?.technologyLevel;
  const hist = worldView?.history;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {/* 魔法体系 */}
      <CollapsibleCard
        title="魔法体系"
        subtitle={magic?.name || undefined}
        expanded={!!expandedSections.magic}
        onToggle={() => toggleSection("magic")}
      >
        <div style={rowStyle}>
          <div style={colStyle}>
            <label style={labelStyle}>名称</label>
            <input
              style={inputStyle}
              value={magic?.name ?? ""}
              placeholder="例：元素魔法"
              onChange={(e) =>
                updateMagic({
                  ...(magic ?? emptyMagicSystem()),
                  name: e.target.value,
                })
              }
            />
          </div>
          <div style={colStyle}>
            <label style={labelStyle}>施法方式</label>
            <input
              style={inputStyle}
              value={magic?.castingMethod ?? ""}
              placeholder="例：咒语 + 手势"
              onChange={(e) =>
                updateMagic({
                  ...(magic ?? emptyMagicSystem()),
                  castingMethod: e.target.value,
                })
              }
            />
          </div>
        </div>
        <div>
          <label style={labelStyle}>描述</label>
          <textarea
            style={textareaStyle}
            value={magic?.description ?? ""}
            placeholder="描述魔法体系的基本原理..."
            rows={2}
            onChange={(e) =>
              updateMagic({
                ...(magic ?? emptyMagicSystem()),
                description: e.target.value,
              })
            }
          />
        </div>
        <StringListEditor
          label="规则"
          values={magic?.rules ?? [""]}
          onChange={(rules) =>
            updateMagic({
              ...(magic ?? emptyMagicSystem()),
              rules,
            })
          }
          placeholder="魔法规则..."
        />
        <div>
          <label style={labelStyle}>限制</label>
          <textarea
            style={textareaStyle}
            value={magic?.limitations ?? ""}
            placeholder="使用魔法的代价和限制..."
            rows={2}
            onChange={(e) =>
              updateMagic({
                ...(magic ?? emptyMagicSystem()),
                limitations: e.target.value,
              })
            }
          />
        </div>
      </CollapsibleCard>

      {/* 科技水平 */}
      <CollapsibleCard
        title="科技水平"
        subtitle={tech?.era || undefined}
        expanded={!!expandedSections.tech}
        onToggle={() => toggleSection("tech")}
      >
        <div style={rowStyle}>
          <div style={colStyle}>
            <label style={labelStyle}>时代</label>
            <input
              style={inputStyle}
              value={tech?.era ?? ""}
              placeholder="例：蒸汽朋克 / 赛博朋克"
              onChange={(e) =>
                updateTech({
                  ...(tech ?? emptyTechnologyLevel()),
                  era: e.target.value,
                })
              }
            />
          </div>
          <div style={colStyle}>
            <label style={labelStyle}>能源来源</label>
            <input
              style={inputStyle}
              value={tech?.energySource ?? ""}
              placeholder="例：魔晶 / 核聚变"
              onChange={(e) =>
                updateTech({
                  ...(tech ?? emptyTechnologyLevel()),
                  energySource: e.target.value,
                })
              }
            />
          </div>
        </div>
        <div>
          <label style={labelStyle}>描述</label>
          <textarea
            style={textareaStyle}
            value={tech?.description ?? ""}
            placeholder="描述科技发展水平..."
            rows={2}
            onChange={(e) =>
              updateTech({
                ...(tech ?? emptyTechnologyLevel()),
                description: e.target.value,
              })
            }
          />
        </div>
        <StringListEditor
          label="关键技术"
          values={tech?.keyTechnologies ?? [""]}
          onChange={(keyTechnologies) =>
            updateTech({
              ...(tech ?? emptyTechnologyLevel()),
              keyTechnologies,
            })
          }
          placeholder="技术名称..."
        />
        <div style={rowStyle}>
          <div style={colStyle}>
            <label style={labelStyle}>交通方式</label>
            <input
              style={inputStyle}
              value={tech?.transportation ?? ""}
              placeholder="例：飞艇 / 传送阵"
              onChange={(e) =>
                updateTech({
                  ...(tech ?? emptyTechnologyLevel()),
                  transportation: e.target.value,
                })
              }
            />
          </div>
          <div style={colStyle}>
            <label style={labelStyle}>通讯方式</label>
            <input
              style={inputStyle}
              value={tech?.communication ?? ""}
              placeholder="例：魔法水晶 / 量子通讯"
              onChange={(e) =>
                updateTech({
                  ...(tech ?? emptyTechnologyLevel()),
                  communication: e.target.value,
                })
              }
            />
          </div>
        </div>
        <div>
          <label style={labelStyle}>限制</label>
          <textarea
            style={textareaStyle}
            value={tech?.limitations ?? ""}
            placeholder="科技的局限性..."
            rows={2}
            onChange={(e) =>
              updateTech({
                ...(tech ?? emptyTechnologyLevel()),
                limitations: e.target.value,
              })
            }
          />
        </div>
      </CollapsibleCard>

      {/* 历史 */}
      <CollapsibleCard
        title="历史"
        subtitle={hist?.calendarSystem || undefined}
        expanded={!!expandedSections.history}
        onToggle={() => toggleSection("history")}
      >
        <div>
          <label style={labelStyle}>历法</label>
          <input
            style={inputStyle}
            value={hist?.calendarSystem ?? ""}
            placeholder="例：大陆历 / 星历"
            onChange={(e) =>
              updateHistory({
                ...(hist ?? emptyWorldHistory()),
                calendarSystem: e.target.value,
              })
            }
          />
        </div>
        <div>
          <label style={labelStyle}>概述</label>
          <textarea
            style={{ ...textareaStyle, minHeight: 80 }}
            value={hist?.overview ?? ""}
            placeholder="世界历史的整体脉络..."
            rows={4}
            onChange={(e) =>
              updateHistory({
                ...(hist ?? emptyWorldHistory()),
                overview: e.target.value,
              })
            }
          />
        </div>

        {/* 历史事件 */}
        <div>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 6,
            }}
          >
            <label style={{ ...labelStyle, marginBottom: 0 }}>重大历史事件</label>
            <button
              style={btnSmall}
              onClick={() => {
                const h = hist ?? emptyWorldHistory();
                updateHistory({
                  ...h,
                  keyEvents: [
                    ...h.keyEvents,
                    {
                      id: newId(),
                      date: emptyHistoryDate(),
                      title: "",
                      description: "",
                    },
                  ],
                });
              }}
            >
              <Plus size={12} /> 添加
            </button>
          </div>
          {(hist?.keyEvents ?? []).length === 0 ? (
            <div style={emptyHint}>暂无历史事件</div>
          ) : (
            (hist?.keyEvents ?? []).map((evt, idx) => (
              <div
                key={evt.id}
                style={{
                  ...cardStyle,
                  padding: 10,
                  marginBottom: 6,
                }}
              >
                <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
                  <input
                    style={{ ...inputStyle, flex: 1 }}
                    value={evt.title}
                    placeholder="事件名称"
                    onChange={(e) => {
                      const events = [...(hist?.keyEvents ?? [])];
                      events[idx] = { ...evt, title: e.target.value };
                      updateHistory({ ...(hist ?? emptyWorldHistory()), keyEvents: events });
                    }}
                  />
                  <button
                    style={{ ...btnDanger, minHeight: 30, padding: "2px 6px" }}
                    onClick={() => {
                      const events = (hist?.keyEvents ?? []).filter((_, j) => j !== idx);
                      updateHistory({ ...(hist ?? emptyWorldHistory()), keyEvents: events });
                    }}
                    title="删除"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
                <DateEditor
                  date={evt.date}
                  onChange={(date) => {
                    const events = [...(hist?.keyEvents ?? [])];
                    events[idx] = { ...evt, date };
                    updateHistory({ ...(hist ?? emptyWorldHistory()), keyEvents: events });
                  }}
                />
                <textarea
                  style={{ ...textareaStyle, marginTop: 6 }}
                  value={evt.description}
                  placeholder="事件描述..."
                  rows={2}
                  onChange={(e) => {
                    const events = [...(hist?.keyEvents ?? [])];
                    events[idx] = { ...evt, description: e.target.value };
                    updateHistory({ ...(hist ?? emptyWorldHistory()), keyEvents: events });
                  }}
                />
                <input
                  style={{ ...inputStyle, marginTop: 4 }}
                  value={evt.impact ?? ""}
                  placeholder="影响（可选）"
                  onChange={(e) => {
                    const events = [...(hist?.keyEvents ?? [])];
                    events[idx] = { ...evt, impact: e.target.value };
                    updateHistory({ ...(hist ?? emptyWorldHistory()), keyEvents: events });
                  }}
                />
              </div>
            ))
          )}
        </div>
      </CollapsibleCard>
    </div>
  );
}

// ==================== 地点面板 ====================

interface LocationsPanelProps {
  locations: Location[];
  onUpdate: (locations: Location[]) => void;
}

function LocationsPanel({ locations, onUpdate }: LocationsPanelProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const addLocation = useCallback(() => {
    const loc = emptyLocation();
    onUpdate([...locations, loc]);
    setExpandedId(loc.id);
  }, [locations, onUpdate]);

  const removeLocation = useCallback(
    (id: string) => {
      onUpdate(locations.filter((l) => l.id !== id));
      if (expandedId === id) setExpandedId(null);
    },
    [locations, onUpdate, expandedId]
  );

  const updateLocation = useCallback(
    (id: string, updates: Partial<Location>) => {
      onUpdate(
        locations.map((l) =>
          l.id === id ? { ...l, ...updates, updatedAt: now() } : l
        )
      );
    },
    [locations, onUpdate]
  );

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}>
        <button style={btnPrimary} onClick={addLocation}>
          <Plus size={12} /> 添加地点
        </button>
      </div>
      {locations.length === 0 ? (
        <div style={emptyHint}>暂无地点，点击上方按钮添加</div>
      ) : (
        locations.map((loc) => (
          <CollapsibleCard
            key={loc.id}
            title={loc.name}
            subtitle={LOCATION_TYPES.find((t) => t.value === loc.type)?.label}
            expanded={expandedId === loc.id}
            onToggle={() => setExpandedId(expandedId === loc.id ? null : loc.id)}
            onRemove={() => removeLocation(loc.id)}
          >
            <div style={rowStyle}>
              <div style={colStyle}>
                <label style={labelStyle}>名称</label>
                <input
                  style={inputStyle}
                  value={loc.name}
                  placeholder="地点名称"
                  onChange={(e) => updateLocation(loc.id, { name: e.target.value })}
                />
              </div>
              <div style={colStyle}>
                <label style={labelStyle}>类型</label>
                <select
                  style={selectStyle}
                  value={loc.type}
                  onChange={(e) =>
                    updateLocation(loc.id, { type: e.target.value as Location["type"] })
                  }
                >
                  {LOCATION_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label style={labelStyle}>描述</label>
              <textarea
                style={textareaStyle}
                value={loc.description}
                placeholder="地点描述..."
                rows={2}
                onChange={(e) => updateLocation(loc.id, { description: e.target.value })}
              />
            </div>
            <div style={rowStyle}>
              <div style={colStyle}>
                <label style={labelStyle}>地形</label>
                <input
                  style={inputStyle}
                  value={loc.geography?.terrain ?? ""}
                  placeholder="例：平原 / 山地"
                  onChange={(e) =>
                    updateLocation(loc.id, {
                      geography: {
                        terrain: e.target.value,
                        climate: loc.geography?.climate ?? "",
                      },
                    })
                  }
                />
              </div>
              <div style={colStyle}>
                <label style={labelStyle}>气候</label>
                <input
                  style={inputStyle}
                  value={loc.geography?.climate ?? ""}
                  placeholder="例：温带 / 热带"
                  onChange={(e) =>
                    updateLocation(loc.id, {
                      geography: {
                        terrain: loc.geography?.terrain ?? "",
                        climate: e.target.value,
                      },
                    })
                  }
                />
              </div>
            </div>
          </CollapsibleCard>
        ))
      )}
    </div>
  );
}

// ==================== 势力面板 ====================

interface FactionsPanelProps {
  factions: Faction[];
  onUpdate: (factions: Faction[]) => void;
}

function FactionsPanel({ factions, onUpdate }: FactionsPanelProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const addFaction = useCallback(() => {
    const f = emptyFaction();
    onUpdate([...factions, f]);
    setExpandedId(f.id);
  }, [factions, onUpdate]);

  const removeFaction = useCallback(
    (id: string) => {
      onUpdate(factions.filter((f) => f.id !== id));
      if (expandedId === id) setExpandedId(null);
    },
    [factions, onUpdate, expandedId]
  );

  const updateFaction = useCallback(
    (id: string, updates: Partial<Faction>) => {
      onUpdate(
        factions.map((f) =>
          f.id === id ? { ...f, ...updates, updatedAt: now() } : f
        )
      );
    },
    [factions, onUpdate]
  );

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}>
        <button style={btnPrimary} onClick={addFaction}>
          <Plus size={12} /> 添加势力
        </button>
      </div>
      {factions.length === 0 ? (
        <div style={emptyHint}>暂无势力，点击上方按钮添加</div>
      ) : (
        factions.map((fac) => (
          <CollapsibleCard
            key={fac.id}
            title={fac.name}
            subtitle={FACTION_TYPES.find((t) => t.value === fac.type)?.label}
            expanded={expandedId === fac.id}
            onToggle={() => setExpandedId(expandedId === fac.id ? null : fac.id)}
            onRemove={() => removeFaction(fac.id)}
          >
            <div style={rowStyle}>
              <div style={colStyle}>
                <label style={labelStyle}>名称</label>
                <input
                  style={inputStyle}
                  value={fac.name}
                  placeholder="势力名称"
                  onChange={(e) => updateFaction(fac.id, { name: e.target.value })}
                />
              </div>
              <div style={colStyle}>
                <label style={labelStyle}>类型</label>
                <select
                  style={selectStyle}
                  value={fac.type}
                  onChange={(e) =>
                    updateFaction(fac.id, { type: e.target.value as Faction["type"] })
                  }
                >
                  {FACTION_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label style={labelStyle}>描述</label>
              <textarea
                style={textareaStyle}
                value={fac.description}
                placeholder="势力描述..."
                rows={2}
                onChange={(e) => updateFaction(fac.id, { description: e.target.value })}
              />
            </div>
            <div>
              <label style={labelStyle}>理念</label>
              <textarea
                style={textareaStyle}
                value={fac.ideology ?? ""}
                placeholder="势力的核心理念和信条..."
                rows={2}
                onChange={(e) => updateFaction(fac.id, { ideology: e.target.value })}
              />
            </div>
          </CollapsibleCard>
        ))
      )}
    </div>
  );
}

// ==================== 时间线面板 ====================

interface TimelinePanelProps {
  timeline?: Timeline;
  onUpdate: (timeline: Timeline) => void;
}

function TimelinePanel({ timeline, onUpdate }: TimelinePanelProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const ensureTimeline = useCallback((): Timeline => {
    if (timeline) return timeline;
    return {
      id: newId(),
      config: { calendarSystem: "" },
      events: [],
      createdAt: now(),
      updatedAt: now(),
    };
  }, [timeline]);

  const updateConfig = useCallback(
    (config: Timeline["config"]) => {
      const tl = ensureTimeline();
      onUpdate({ ...tl, config, updatedAt: now() });
    },
    [ensureTimeline, onUpdate]
  );

  const addEvent = useCallback(() => {
    const tl = ensureTimeline();
    const evt = emptyTimelineEvent();
    onUpdate({ ...tl, events: [...tl.events, evt], updatedAt: now() });
    setExpandedId(evt.id);
  }, [ensureTimeline, onUpdate]);

  const removeEvent = useCallback(
    (id: string) => {
      const tl = ensureTimeline();
      onUpdate({
        ...tl,
        events: tl.events.filter((e) => e.id !== id),
        updatedAt: now(),
      });
      if (expandedId === id) setExpandedId(null);
    },
    [ensureTimeline, onUpdate, expandedId]
  );

  const updateEvent = useCallback(
    (id: string, updates: Partial<TimelineEvent>) => {
      const tl = ensureTimeline();
      onUpdate({
        ...tl,
        events: tl.events.map((e) => (e.id === id ? { ...e, ...updates } : e)),
        updatedAt: now(),
      });
    },
    [ensureTimeline, onUpdate]
  );

  const config = timeline?.config;
  const events = timeline?.events ?? [];

  return (
    <div>
      {/* 时间线配置 */}
      <div
        style={{
          ...cardStyle,
          padding: 12,
          marginBottom: 12,
        }}
      >
        <label style={labelStyle}>历法体系</label>
        <input
          style={inputStyle}
          value={config?.calendarSystem ?? ""}
          placeholder="例：大陆历 / 星历 / 公元纪年"
          onChange={(e) => updateConfig({ ...config, calendarSystem: e.target.value })}
        />
        <div style={{ ...rowStyle, marginTop: 8 }}>
          <div style={colStyle}>
            <label style={labelStyle}>起始年份</label>
            <input
              style={inputStyle}
              type="number"
              value={config?.startYear ?? ""}
              placeholder="可选"
              onChange={(e) =>
                updateConfig({
                  ...config,
                  calendarSystem: config?.calendarSystem ?? "",
                  startYear: e.target.value ? Number(e.target.value) : undefined,
                })
              }
            />
          </div>
          <div style={colStyle}>
            <label style={labelStyle}>名称</label>
            <input
              style={inputStyle}
              value={config?.name ?? ""}
              placeholder="例：第三纪元"
              onChange={(e) =>
                updateConfig({
                  ...config,
                  calendarSystem: config?.calendarSystem ?? "",
                  name: e.target.value,
                })
              }
            />
          </div>
        </div>
      </div>

      {/* 事件列表 */}
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}>
        <button style={btnPrimary} onClick={addEvent}>
          <Plus size={12} /> 添加事件
        </button>
      </div>
      {events.length === 0 ? (
        <div style={emptyHint}>暂无时间线事件，点击上方按钮添加</div>
      ) : (
        events
          .slice()
          .sort((a, b) => {
            const ya = a.date.year * 10000 + (a.date.month ?? 0) * 100 + (a.date.day ?? 0);
            const yb = b.date.year * 10000 + (b.date.month ?? 0) * 100 + (b.date.day ?? 0);
            return ya - yb;
          })
          .map((evt) => (
            <CollapsibleCard
              key={evt.id}
              title={evt.title}
              subtitle={`${evt.date.year}${evt.date.month ? `/${evt.date.month}` : ""}${evt.date.day ? `/${evt.date.day}` : ""} · ${TIMELINE_EVENT_TYPES.find((t) => t.value === evt.type)?.label ?? ""}`}
              expanded={expandedId === evt.id}
              onToggle={() => setExpandedId(expandedId === evt.id ? null : evt.id)}
              onRemove={() => removeEvent(evt.id)}
            >
              <div style={rowStyle}>
                <div style={{ ...colStyle, flex: 2 }}>
                  <label style={labelStyle}>标题</label>
                  <input
                    style={inputStyle}
                    value={evt.title}
                    placeholder="事件名称"
                    onChange={(e) => updateEvent(evt.id, { title: e.target.value })}
                  />
                </div>
                <div style={colStyle}>
                  <label style={labelStyle}>类型</label>
                  <select
                    style={selectStyle}
                    value={evt.type}
                    onChange={(e) =>
                      updateEvent(evt.id, { type: e.target.value as TimelineEvent["type"] })
                    }
                  >
                    {TIMELINE_EVENT_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <DateEditor
                date={evt.date}
                onChange={(date) => updateEvent(evt.id, { date })}
              />
              <div>
                <label style={labelStyle}>描述</label>
                <textarea
                  style={textareaStyle}
                  value={evt.description}
                  placeholder="事件描述..."
                  rows={2}
                  onChange={(e) => updateEvent(evt.id, { description: e.target.value })}
                />
              </div>
              <input
                style={inputStyle}
                value={evt.impact ?? ""}
                placeholder="影响（可选）"
                onChange={(e) => updateEvent(evt.id, { impact: e.target.value })}
              />
            </CollapsibleCard>
          ))
      )}
    </div>
  );
}

// ==================== 规则体系面板 ====================

interface RuleSystemsPanelProps {
  ruleSystems: RuleSystem[];
  onUpdate: (ruleSystems: RuleSystem[]) => void;
}

function RuleSystemsPanel({ ruleSystems, onUpdate }: RuleSystemsPanelProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const addRuleSystem = useCallback(() => {
    const rs = emptyRuleSystem();
    onUpdate([...ruleSystems, rs]);
    setExpandedId(rs.id);
  }, [ruleSystems, onUpdate]);

  const removeRuleSystem = useCallback(
    (id: string) => {
      onUpdate(ruleSystems.filter((r) => r.id !== id));
      if (expandedId === id) setExpandedId(null);
    },
    [ruleSystems, onUpdate, expandedId]
  );

  const updateRuleSystem = useCallback(
    (id: string, updates: Partial<RuleSystem>) => {
      onUpdate(
        ruleSystems.map((r) =>
          r.id === id ? { ...r, ...updates, updatedAt: now() } : r
        )
      );
    },
    [ruleSystems, onUpdate]
  );

  const updateLevels = useCallback(
    (id: string, levels: RuleLevel[]) => {
      updateRuleSystem(id, { levels });
    },
    [updateRuleSystem]
  );

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}>
        <button style={btnPrimary} onClick={addRuleSystem}>
          <Plus size={12} /> 添加规则体系
        </button>
      </div>
      {ruleSystems.length === 0 ? (
        <div style={emptyHint}>暂无规则体系，点击上方按钮添加</div>
      ) : (
        ruleSystems.map((rs) => (
          <CollapsibleCard
            key={rs.id}
            title={rs.name}
            subtitle={RULE_SYSTEM_TYPES.find((t) => t.value === rs.type)?.label}
            expanded={expandedId === rs.id}
            onToggle={() => setExpandedId(expandedId === rs.id ? null : rs.id)}
            onRemove={() => removeRuleSystem(rs.id)}
          >
            <div style={rowStyle}>
              <div style={colStyle}>
                <label style={labelStyle}>名称</label>
                <input
                  style={inputStyle}
                  value={rs.name}
                  placeholder="规则体系名称"
                  onChange={(e) => updateRuleSystem(rs.id, { name: e.target.value })}
                />
              </div>
              <div style={colStyle}>
                <label style={labelStyle}>类型</label>
                <select
                  style={selectStyle}
                  value={rs.type}
                  onChange={(e) =>
                    updateRuleSystem(rs.id, { type: e.target.value as RuleSystemType })
                  }
                >
                  {RULE_SYSTEM_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label style={labelStyle}>描述</label>
              <textarea
                style={textareaStyle}
                value={rs.description}
                placeholder="规则体系描述..."
                rows={2}
                onChange={(e) => updateRuleSystem(rs.id, { description: e.target.value })}
              />
            </div>

            {/* 等级/层级 */}
            <div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 6,
                }}
              >
                <label style={{ ...labelStyle, marginBottom: 0 }}>
                  等级层级（{rs.levels.length} 级）
                </label>
                <button
                  style={btnSmall}
                  onClick={() =>
                    updateLevels(rs.id, [
                      ...rs.levels,
                      { name: "", description: "", order: rs.levels.length },
                    ])
                  }
                >
                  <Plus size={12} /> 添加等级
                </button>
              </div>
              {rs.levels.map((level, idx) => (
                <div
                  key={idx}
                  style={{
                    display: "flex",
                    gap: 6,
                    alignItems: "flex-start",
                    marginBottom: 6,
                    padding: "8px 10px",
                    background: "rgba(9, 9, 8, 0.5)",
                    borderRadius: 5,
                    border: "1px solid rgba(197, 164, 93, 0.12)",
                  }}
                >
                  <div
                    style={{
                      color: "#c5a45d",
                      fontSize: 12,
                      fontWeight: 700,
                      minWidth: 24,
                      textAlign: "center",
                      paddingTop: 6,
                    }}
                  >
                    {idx + 1}
                  </div>
                  <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 4 }}>
                    <input
                      style={inputStyle}
                      value={level.name}
                      placeholder="等级名称"
                      onChange={(e) => {
                        const levels = [...rs.levels];
                        levels[idx] = { ...level, name: e.target.value };
                        updateLevels(rs.id, levels);
                      }}
                    />
                    <input
                      style={inputStyle}
                      value={level.description}
                      placeholder="等级描述"
                      onChange={(e) => {
                        const levels = [...rs.levels];
                        levels[idx] = { ...level, description: e.target.value };
                        updateLevels(rs.id, levels);
                      }}
                    />
                    <input
                      style={inputStyle}
                      value={level.requirements ?? ""}
                      placeholder="晋级条件（可选）"
                      onChange={(e) => {
                        const levels = [...rs.levels];
                        levels[idx] = { ...level, requirements: e.target.value };
                        updateLevels(rs.id, levels);
                      }}
                    />
                    <input
                      style={inputStyle}
                      value={level.abilities ?? ""}
                      placeholder="能力（可选）"
                      onChange={(e) => {
                        const levels = [...rs.levels];
                        levels[idx] = { ...level, abilities: e.target.value };
                        updateLevels(rs.id, levels);
                      }}
                    />
                  </div>
                  <button
                    style={{ ...btnDanger, minHeight: 28, padding: "2px 6px", marginTop: 4 }}
                    onClick={() => {
                      const levels = rs.levels.filter((_, j) => j !== idx);
                      updateLevels(
                        rs.id,
                        levels.map((l, i) => ({ ...l, order: i }))
                      );
                    }}
                    title="删除等级"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          </CollapsibleCard>
        ))
      )}
    </div>
  );
}

// ==================== 可折叠区块 ====================

function CollapsibleSection({
  title,
  icon,
  expanded,
  onToggle,
  children,
}: {
  title: string;
  icon?: React.ReactNode;
  expanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div style={{
      border: "1px solid rgba(197, 164, 93, 0.12)",
      borderRadius: 8,
      overflow: "hidden",
      marginBottom: 4,
    }}>
      <div
        onClick={onToggle}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "10px 14px",
          cursor: "pointer",
          userSelect: "none",
          background: "rgba(197, 164, 93, 0.04)",
          borderBottom: expanded ? "1px solid rgba(197, 164, 93, 0.12)" : "none",
        }}
      >
        {expanded ? (
          <ChevronDown size={14} style={{ color: "#c5a45d", flexShrink: 0 }} />
        ) : (
          <ChevronRight size={14} style={{ color: "#c5a45d", flexShrink: 0 }} />
        )}
        {icon}
        <span style={{ fontSize: 13, fontWeight: 600, color: "#ece6d2" }}>{title}</span>
      </div>
      {expanded && <div style={{ padding: "12px 14px" }}>{children}</div>}
    </div>
  );
}

// ==================== AI 生成栏 ====================

interface AIGenerateBarProps {
  placeholder?: string;
  onGenerate: (userPrompt: string) => Promise<void>;
  isGenerating: boolean;
  label?: string;
}

function AIGenerateBar({ placeholder, onGenerate, isGenerating, label }: AIGenerateBarProps) {
  const [prompt, setPrompt] = useState("");

  const handleGenerate = useCallback(async () => {
    await onGenerate(prompt.trim());
  }, [prompt, onGenerate]);

  return (
    <div style={{
      display: "flex",
      gap: 8,
      alignItems: "flex-end",
      padding: "10px 12px",
      background: "rgba(197, 164, 93, 0.04)",
      border: "1px solid rgba(197, 164, 93, 0.12)",
      borderRadius: 8,
      marginBottom: 10,
    }}>
      <div style={{ flex: 1 }}>
        <label style={{ display: "block", fontSize: 11, color: "#a09880", marginBottom: 4 }}>
          {label ?? "AI 辅助生成"}
        </label>
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={placeholder ?? "输入补充要求（可留空直接生成），如：偏修仙风格、需要详细的等级划分..."}
          rows={2}
          style={{
            width: "100%",
            padding: "6px 10px",
            background: "rgba(9,9,8,0.5)",
            border: "1px solid rgba(197,164,93,0.15)",
            borderRadius: 5,
            color: "#ece6d2",
            fontSize: 12,
            outline: "none",
            resize: "vertical",
            lineHeight: 1.5,
          }}
        />
      </div>
      <button
        onClick={() => void handleGenerate()}
        disabled={isGenerating}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 5,
          padding: "8px 16px",
          background: "linear-gradient(135deg, rgba(197,164,93,0.2), rgba(197,164,93,0.08))",
          border: "1px solid rgba(197,164,93,0.45)",
          borderRadius: 6,
          color: "#f2ead5",
          fontSize: 12,
          fontWeight: 600,
          cursor: isGenerating ? "default" : "pointer",
          opacity: isGenerating ? 0.6 : 1,
          whiteSpace: "nowrap",
          minHeight: 36,
          flexShrink: 0,
        }}
      >
        {isGenerating ? (
          <>
            <Loader2 size={14} className="spin" />
            生成中...
          </>
        ) : (
          <>
            <Sparkles size={14} />
            AI 生成
          </>
        )}
      </button>
    </div>
  );
}

// ==================== 主组件 ====================

// 导入模块化系统
import {
  GenrePresetSelector,
  ModuleSelector,
  ModuleContentEditor,
  GENRE_PRESETS,
  WORLD_MODULES,
  type NovelGenre,
  type ModuleKey,
  type WorldData,
} from "./WorldBuildingModules";

export default function StepWorldBuilding({ project, onUpdate, apiKey }: StepWorldBuildingProps) {
  const [activeTab, setActiveTab] = useState<TabKey>("worldview");
  const [genreExpanded, setGenreExpanded] = useState(true);
  const [modulesExpanded, setModulesExpanded] = useState(true);
  const [aiGenerating, setAiGenerating] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiSuccess, setAiSuccess] = useState<string | null>(null);
  const [genre, setGenre] = useState<NovelGenre>(() => (project.worldGenre as NovelGenre) ?? "custom");
  const [selectedModules, setSelectedModules] = useState<Set<ModuleKey>>(() => {
    if (project.worldSelectedModules && project.worldSelectedModules.length > 0) {
      return new Set(project.worldSelectedModules as ModuleKey[]);
    }
    return new Set(["power", "levels", "geography", "society", "history"]);
  });
  const [worldData, setWorldData] = useState<WorldData>(() => {
    // 从已有数据初始化
    const wv = project.worldView;
    const data: WorldData = {};
    if (wv?.magicSystem) {
      data.power = {
        name: wv.magicSystem.name ?? "",
        rules: wv.magicSystem.rules?.join("\n") ?? "",
        limitations: wv.magicSystem.limitations ?? "",
        castingMethod: wv.magicSystem.castingMethod ?? "",
      };
    }
    if (wv?.technologyLevel) {
      data.tech = {
        era: wv.technologyLevel.era ?? "",
        description: wv.technologyLevel.description ?? "",
      };
    }
    if (wv?.history) {
      data.history = {
        overview: wv.history.overview ?? "",
        calendarSystem: wv.history.calendarSystem ?? "",
      };
    }
    return data;
  });

  // 从 project 提取数据
  const locations = project.locations ?? [];
  const factions = project.factions ?? [];
  const timeline = project.timeline;
  const ruleSystems = project.ruleSystems ?? [];

  // 类型选择 → 自动勾选模块 → 持久化
  const handleGenreSelect = useCallback((g: NovelGenre) => {
    setGenre(g);
    const preset = GENRE_PRESETS.find((p) => p.key === g);
    if (preset && preset.modules.length > 0) {
      setSelectedModules(new Set(preset.modules));
      onUpdate({ worldGenre: g, worldSelectedModules: preset.modules });
    } else {
      onUpdate({ worldGenre: g });
    }
  }, [onUpdate]);

  // 模块勾选 → 持久化
  const handleModuleToggle = useCallback((key: ModuleKey) => {
    setSelectedModules((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      // 持久化到 project
      onUpdate({ worldSelectedModules: Array.from(next) });
      return next;
    });
  }, [onUpdate]);

  // 模块数据更新
  const handleModuleDataChange = useCallback((moduleKey: string, fieldKey: string, value: string | string[]) => {
    setWorldData((prev) => ({
      ...prev,
      [moduleKey]: {
        ...(prev[moduleKey] ?? {}),
        [fieldKey]: value,
      },
    }));
    // 同步到 project
    const updated = { ...worldData, [moduleKey]: { ...(worldData[moduleKey] ?? {}), [fieldKey]: value } };
    syncToWorldView(updated);
  }, [worldData, project]);

  // 同步模块数据到 project.worldView
  const syncToWorldView = useCallback((data: WorldData) => {
    const base = project.worldView ?? { id: `wv-${Date.now()}`, createdAt: Date.now(), updatedAt: Date.now() };
    const wv = { ...base };
    if (data.power) {
      wv.magicSystem = {
        name: (data.power.name as string) ?? "",
        description: (data.power.source as string) ?? "",
        rules: typeof data.power.rules === "string" ? data.power.rules.split("\n").filter(Boolean) : [],
        limitations: (data.power.limitations as string) ?? "",
        castingMethod: (data.power.castingMethod as string) ?? "",
      };
    }
    if (data.tech) {
      wv.technologyLevel = {
        era: (data.tech.era as string) ?? "",
        description: (data.tech.description as string) ?? "",
        keyTechnologies: [],
        limitations: "",
      };
    }
    if (data.history) {
      wv.history = {
        overview: (data.history.overview as string) ?? "",
        calendarSystem: (data.history.calendarSystem as string) ?? "",
        keyEvents: [],
      };
    }
    wv.updatedAt = Date.now();
    onUpdate({ worldView: wv });
  }, [project.worldView, onUpdate]);

  // 各面板的更新回调
  const handleLocationsUpdate = useCallback(
    (locs: Location[]) => { onUpdate({ locations: locs }); },
    [onUpdate]
  );

  const handleFactionsUpdate = useCallback(
    (facs: Faction[]) => { onUpdate({ factions: facs }); },
    [onUpdate]
  );

  const handleTimelineUpdate = useCallback(
    (tl: Timeline) => { onUpdate({ timeline: tl }); },
    [onUpdate]
  );

  const handleRuleSystemsUpdate = useCallback(
    (rs: RuleSystem[]) => { onUpdate({ ruleSystems: rs }); },
    [onUpdate]
  );

  // ==================== AI 生成处理 ====================

  // 健壮的 JSON 提取：支持 markdown 代码块、纯 JSON 等
  function extractJSON(text: string): string | null {
    // 先尝试从 ```json ... ``` 中提取
    const codeBlockMatch = text.match(/```(?:json)?\s*\n?([\s\S]*?)\n?\s*```/);
    if (codeBlockMatch) {
      return codeBlockMatch[1].trim();
    }
    // 尝试匹配最外层的 { } 或 [ ]（使用括号计数避免被末尾解释文字中的括号干扰）
    const braceStart = text.indexOf("{");
    const bracketStart = text.indexOf("[");
    let start = -1;
    let openChar = "";
    let closeChar = "";
    if (braceStart >= 0 && (bracketStart < 0 || braceStart < bracketStart)) {
      start = braceStart;
      openChar = "{";
      closeChar = "}";
    } else if (bracketStart >= 0) {
      start = bracketStart;
      openChar = "[";
      closeChar = "]";
    }
    if (start < 0) return null;
    // 用括号计数向前扫描找到真正的闭合位置
    let depth = 0;
    let inString = false;
    let escape = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (escape) { escape = false; continue; }
      if (ch === "\\" && inString) { escape = true; continue; }
      if (ch === '"') { inString = !inString; continue; }
      if (inString) continue;
      if (ch === openChar) depth++;
      else if (ch === closeChar) {
        depth--;
        if (depth === 0) {
          return text.substring(start, i + 1);
        }
      }
    }
    return null;
  }

  const buildContext = useCallback(() => {
    const genreLabel = GENRE_PRESETS.find((g) => g.key === genre)?.label ?? "自定义";
    const moduleLabels = WORLD_MODULES.filter((m) => selectedModules.has(m.key)).map((m) => m.label).join("、");
    return `小说标题：${project.title || "未命名"}\n小说类型：${genreLabel}\n已选模块：${moduleLabels || "无"}`;
  }, [project.title, genre, selectedModules]);

  // AI 生成世界观模块数据
  const handleAIGenerateWorldview = useCallback(async (userPrompt: string) => {
    if (!apiKey) { setAiError("请先配置 API Key"); return; }
    setAiGenerating("worldview");
    setAiError(null);
    setAiSuccess(null);
    try {
      const activeModules = WORLD_MODULES.filter((m) => selectedModules.has(m.key));
      if (activeModules.length === 0) { setAiError("请先勾选至少一个世界观模块"); return; }
      const fieldsDesc = activeModules.map((m) => {
        return `[${m.key}] ${m.label}：${m.fields.map((f) => `${f.label}(key="${f.key}", ${f.type === "list" ? "列表，用换行分隔" : "文本"})`).join("、")}`;
      }).join("\n");

      const systemPrompt = `你是一位专业的小说世界观架构师。请根据用户提供的小说信息，为以下世界观模块生成详细内容。
请严格以 JSON 格式输出，外层 key 为模块 key，内层 key 为字段 key：
{
  "power": { "name": "值", "source": "值", "rules": "规则1\\n规则2", "limitations": "值", "castingMethod": "值" },
  "levels": { "systemName": "值", "levels": "等级1\\n等级2", "promotion": "值" },
  ...
}
模块和字段 key 对照：
${fieldsDesc}
只输出 JSON，不要任何其他文字、解释或 markdown 标记。`;

      const userMsg = `${buildContext()}\n\n${userPrompt ? `用户补充要求：${userPrompt}` : "请为每个已选模块生成丰富详细的内容。"}`;

      const result = await callLLM(
        [
          { role: "system", content: systemPrompt },
          { role: "user", content: userMsg },
        ],
        { apiKey, temperature: 0.7 }
      );

      if (result.error) throw new Error(result.error);
      if (!result.content?.trim()) throw new Error("AI 返回内容为空");

      // 解析 JSON
      const jsonStr = extractJSON(result.content);
      if (!jsonStr) throw new Error("AI 返回中未找到有效 JSON，请重试");
      let parsed: Record<string, Record<string, string>>;
      try {
        parsed = JSON.parse(jsonStr);
      } catch {
        throw new Error("AI 返回的 JSON 格式有误，请重试");
      }

      // 合并到 worldData
      const newData = { ...worldData };
      let filledCount = 0;
      for (const [moduleKey, fields] of Object.entries(parsed)) {
        if (selectedModules.has(moduleKey as ModuleKey) && typeof fields === "object" && fields !== null) {
          newData[moduleKey] = { ...(newData[moduleKey] ?? {}), ...fields };
          filledCount++;
        }
      }
      setWorldData(newData);
      syncToWorldView(newData);
      setAiSuccess(`已成功填充 ${filledCount} 个模块的内容，可自由修改`);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "AI 生成失败");
    } finally {
      setAiGenerating(null);
    }
  }, [apiKey, selectedModules, worldData, buildContext, syncToWorldView]);

  // AI 生成地点
  const handleAIGenerateLocations = useCallback(async (userPrompt: string) => {
    if (!apiKey) { setAiError("请先配置 API Key"); return; }
    setAiGenerating("locations");
    setAiError(null);
    setAiSuccess(null);
    try {
      const systemPrompt = `你是一位专业的小说世界观架构师。请根据用户提供的小说信息，生成 3-5 个重要地点。
请严格以 JSON 数组格式输出：
[{"name":"地点名","type":"city|region|building|landmark|dungeon|wilderness|other","description":"描述","terrain":"地形","climate":"气候"}]
只输出 JSON 数组，不要任何其他文字或 markdown 标记。`;

      const userMsg = `${buildContext()}\n已有地点：${locations.map((l) => l.name).join("、") || "无"}\n\n${userPrompt ? `用户补充要求：${userPrompt}` : "请生成与小说世界观匹配的重要地点。"}`;

      const result = await callLLM(
        [{ role: "system", content: systemPrompt }, { role: "user", content: userMsg }],
        { apiKey, temperature: 0.7 }
      );
      if (result.error) throw new Error(result.error);
      if (!result.content?.trim()) throw new Error("AI 返回内容为空");
      const jsonStr = extractJSON(result.content);
      if (!jsonStr) throw new Error("AI 返回中未找到有效 JSON，请重试");
      let parsed: Array<{ name: string; type: string; description: string; terrain: string; climate: string }>;
      try { parsed = JSON.parse(jsonStr); } catch { throw new Error("AI 返回的 JSON 格式有误，请重试"); }

      const newLocs = parsed.map((item) => ({
        ...emptyLocation(),
        name: item.name ?? "",
        type: (LOCATION_TYPES.some((t) => t.value === item.type) ? item.type : "other") as Location["type"],
        description: item.description ?? "",
        geography: { terrain: item.terrain ?? "", climate: item.climate ?? "" },
      }));
      onUpdate({ locations: [...locations, ...newLocs] });
      setAiSuccess(`已添加 ${newLocs.length} 个地点，可自由修改`);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "AI 生成失败");
    } finally {
      setAiGenerating(null);
    }
  }, [apiKey, locations, buildContext, onUpdate]);

  // AI 生成势力
  const handleAIGenerateFactions = useCallback(async (userPrompt: string) => {
    if (!apiKey) { setAiError("请先配置 API Key"); return; }
    setAiGenerating("factions");
    setAiError(null);
    setAiSuccess(null);
    try {
      const systemPrompt = `你是一位专业的小说世界观架构师。请根据用户提供的小说信息，生成 3-5 个重要势力/组织。
请严格以 JSON 数组格式输出：
[{"name":"势力名","type":"kingdom|empire|sect|guild|family|tribe|organization|alliance|other","description":"描述","ideology":"理念"}]
只输出 JSON 数组，不要任何其他文字或 markdown 标记。`;

      const userMsg = `${buildContext()}\n已有势力：${factions.map((f) => f.name).join("、") || "无"}\n\n${userPrompt ? `用户补充要求：${userPrompt}` : "请生成与小说世界观匹配的势力组织。"}`;

      const result = await callLLM(
        [{ role: "system", content: systemPrompt }, { role: "user", content: userMsg }],
        { apiKey, temperature: 0.7 }
      );
      if (result.error) throw new Error(result.error);
      if (!result.content?.trim()) throw new Error("AI 返回内容为空");
      const jsonStr = extractJSON(result.content);
      if (!jsonStr) throw new Error("AI 返回中未找到有效 JSON，请重试");
      let parsed: Array<{ name: string; type: string; description: string; ideology: string }>;
      try { parsed = JSON.parse(jsonStr); } catch { throw new Error("AI 返回的 JSON 格式有误，请重试"); }

      const newFacs = parsed.map((item) => ({
        ...emptyFaction(),
        name: item.name ?? "",
        type: (FACTION_TYPES.some((t) => t.value === item.type) ? item.type : "other") as Faction["type"],
        description: item.description ?? "",
        ideology: item.ideology ?? "",
      }));
      onUpdate({ factions: [...factions, ...newFacs] });
      setAiSuccess(`已添加 ${newFacs.length} 个势力，可自由修改`);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "AI 生成失败");
    } finally {
      setAiGenerating(null);
    }
  }, [apiKey, factions, buildContext, onUpdate]);

  // AI 生成时间线
  const handleAIGenerateTimeline = useCallback(async (userPrompt: string) => {
    if (!apiKey) { setAiError("请先配置 API Key"); return; }
    setAiGenerating("timeline");
    setAiError(null);
    setAiSuccess(null);
    try {
      const systemPrompt = `你是一位专业的小说世界观架构师。请根据用户提供的小说信息，生成 5-8 个重要时间线事件。
请严格以 JSON 格式输出：
{"calendarSystem":"历法名称","events":[{"year":年份数字,"month":月份或null,"day":日期或null,"title":"事件标题","type":"plot|character|world|faction|battle|discovery|other","description":"描述","impact":"影响"}]}
只输出 JSON，不要任何其他文字或 markdown 标记。`;

      const userMsg = `${buildContext()}\n已有事件数：${timeline?.events.length ?? 0}\n\n${userPrompt ? `用户补充要求：${userPrompt}` : "请生成从世界创生到故事开始前的重要时间线事件。"}`;

      const result = await callLLM(
        [{ role: "system", content: systemPrompt }, { role: "user", content: userMsg }],
        { apiKey, temperature: 0.7 }
      );
      if (result.error) throw new Error(result.error);
      if (!result.content?.trim()) throw new Error("AI 返回内容为空");
      const jsonStr = extractJSON(result.content);
      if (!jsonStr) throw new Error("AI 返回中未找到有效 JSON，请重试");
      let parsed: {
        calendarSystem?: string;
        events: Array<{ year: number; month?: number | null; day?: number | null; title: string; type: string; description: string; impact?: string }>;
      };
      try { parsed = JSON.parse(jsonStr); } catch { throw new Error("AI 返回的 JSON 格式有误，请重试"); }

      const baseTimeline = timeline ?? {
        id: newId(),
        config: { calendarSystem: "" },
        events: [],
        createdAt: now(),
        updatedAt: now(),
      };

      const newEvents = (parsed.events ?? []).map((evt) => ({
        id: newId(),
        date: { year: evt.year ?? 0, month: evt.month ?? undefined, day: evt.day ?? undefined },
        title: evt.title ?? "",
        description: evt.description ?? "",
        type: (TIMELINE_EVENT_TYPES.some((t) => t.value === evt.type) ? evt.type : "other") as TimelineEvent["type"],
        impact: evt.impact,
      }));

      onUpdate({
        timeline: {
          ...baseTimeline,
          config: {
            ...baseTimeline.config,
            calendarSystem: parsed.calendarSystem ?? baseTimeline.config.calendarSystem,
          },
          events: [...baseTimeline.events, ...newEvents],
          updatedAt: now(),
        },
      });
      setAiSuccess(`已添加 ${newEvents.length} 个时间线事件，可自由修改`);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "AI 生成失败");
    } finally {
      setAiGenerating(null);
    }
  }, [apiKey, timeline, buildContext, onUpdate]);

  // AI 生成规则体系
  const handleAIGenerateRules = useCallback(async (userPrompt: string) => {
    if (!apiKey) { setAiError("请先配置 API Key"); return; }
    setAiGenerating("rules");
    setAiError(null);
    setAiSuccess(null);
    try {
      const systemPrompt = `你是一位专业的小说世界观架构师。请根据用户提供的小说信息，生成 1-2 个规则体系（如修炼体系、魔法体系等），每个包含 5-8 个等级。
请严格以 JSON 数组格式输出：
[{"name":"体系名称","type":"cultivation|magic|tech|currency|organization|profession|title|custom","description":"描述","levels":[{"name":"等级名","description":"描述","requirements":"晋级条件","abilities":"能力"}]}]
只输出 JSON 数组，不要任何其他文字或 markdown 标记。`;

      const userMsg = `${buildContext()}\n已有规则体系：${ruleSystems.map((r) => r.name).join("、") || "无"}\n\n${userPrompt ? `用户补充要求：${userPrompt}` : "请生成与小说世界观匹配的规则体系。"}`;

      const result = await callLLM(
        [{ role: "system", content: systemPrompt }, { role: "user", content: userMsg }],
        { apiKey, temperature: 0.7 }
      );
      if (result.error) throw new Error(result.error);
      if (!result.content?.trim()) throw new Error("AI 返回内容为空");
      const jsonStr = extractJSON(result.content);
      if (!jsonStr) throw new Error("AI 返回中未找到有效 JSON，请重试");
      let parsed: Array<{
        name: string; type: string; description: string;
        levels: Array<{ name: string; description: string; requirements?: string; abilities?: string }>;
      }>;
      try { parsed = JSON.parse(jsonStr); } catch { throw new Error("AI 返回的 JSON 格式有误，请重试"); }

      const newSystems = parsed.map((item) => ({
        ...emptyRuleSystem(),
        name: item.name ?? "",
        type: (RULE_SYSTEM_TYPES.some((t) => t.value === item.type) ? item.type : "custom") as RuleSystemType,
        description: item.description ?? "",
        levels: (item.levels ?? []).map((l, i) => ({
          name: l.name ?? "",
          description: l.description ?? "",
          requirements: l.requirements ?? "",
          abilities: l.abilities ?? "",
          order: i,
        })),
      }));
      onUpdate({ ruleSystems: [...ruleSystems, ...newSystems] });
      setAiSuccess(`已添加 ${newSystems.length} 个规则体系，可自由修改`);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "AI 生成失败");
    } finally {
      setAiGenerating(null);
    }
  }, [apiKey, ruleSystems, buildContext, onUpdate]);

  // 统计各部分数量
  const counts = useMemo(
    () => ({
      worldview: selectedModules.size,
      locations: locations.length,
      factions: factions.length,
      timeline: timeline?.events.length ?? 0,
      rules: ruleSystems.length,
    }),
    [selectedModules, locations, factions, timeline, ruleSystems]
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      {/* 小说类型选择 — 可折叠 */}
      <div style={{ padding: "10px 16px 0", flexShrink: 0 }}>
        <CollapsibleSection
          title="小说类型"
          expanded={genreExpanded}
          onToggle={() => setGenreExpanded(!genreExpanded)}
        >
          <div style={{ fontSize: 12, color: "#a09880", marginBottom: 8 }}>
            选择小说类型自动推荐世界观模块，或手动勾选需要的模块（均为可选）
          </div>
          <GenrePresetSelector selected={genre} onSelect={handleGenreSelect} />
        </CollapsibleSection>
      </div>

      {/* 模块选择 — 可折叠 */}
      <div style={{ padding: "4px 16px 0", flexShrink: 0 }}>
        <CollapsibleSection
          title="世界观模块"
          expanded={modulesExpanded}
          onToggle={() => setModulesExpanded(!modulesExpanded)}
        >
          <div style={{ fontSize: 11, color: "#7a7360", marginBottom: 6 }}>勾选需要构建的内容：</div>
          <ModuleSelector selectedModules={selectedModules} onToggle={handleModuleToggle} />
        </CollapsibleSection>
      </div>

      {/* 标签栏 */}
      <div style={{
        display: "flex",
        gap: 0,
        borderBottom: "1px solid rgba(197, 164, 93, 0.18)",
        flexShrink: 0,
        overflowX: "auto",
      }}>
        {TABS.map((tab) => {
          const count = counts[tab.key];
          return (
            <button
              key={tab.key}
              style={tabStyle(activeTab === tab.key)}
              onClick={() => setActiveTab(tab.key)}
            >
              {tab.icon}
              {tab.label}
              {count > 0 && (
                <span style={{ fontSize: 10, background: "rgba(197, 164, 93, 0.2)", color: "#c5a45d", borderRadius: 8, padding: "1px 6px", minWidth: 16, textAlign: "center" }}>
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* 内容区 */}
      <div style={{ flex: 1, overflow: "auto", padding: "14px 16px" }}>
        {/* AI 错误/成功提示 */}
        {aiError && (
          <div style={{
            padding: "8px 12px",
            marginBottom: 10,
            background: "rgba(220, 60, 60, 0.12)",
            border: "1px solid rgba(220, 60, 60, 0.3)",
            borderRadius: 6,
            color: "#e88",
            fontSize: 13,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}>
            <span>⚠ {aiError}</span>
            <button onClick={() => setAiError(null)} style={{ background: "none", border: "none", color: "#e88", cursor: "pointer", fontSize: 16, padding: "0 4px" }}>×</button>
          </div>
        )}
        {aiSuccess && !aiError && (
          <div style={{
            padding: "8px 12px",
            marginBottom: 10,
            background: "rgba(76, 175, 80, 0.1)",
            border: "1px solid rgba(76, 175, 80, 0.25)",
            borderRadius: 6,
            color: "#8bc34a",
            fontSize: 13,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}>
            <span>✓ {aiSuccess}</span>
            <button onClick={() => setAiSuccess(null)} style={{ background: "none", border: "none", color: "#8bc34a", cursor: "pointer", fontSize: 16, padding: "0 4px" }}>×</button>
          </div>
        )}

        {activeTab === "worldview" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <AIGenerateBar
              label="AI 一键生成世界观"
              placeholder="输入补充要求，如：偏修仙风格、需要详细的等级划分、世界观要有龙族和精灵..."
              onGenerate={handleAIGenerateWorldview}
              isGenerating={aiGenerating === "worldview"}
            />
            {selectedModules.size === 0 ? (
              <div style={{ padding: 30, textAlign: "center", color: "#7a7360", fontSize: 13 }}>
                请在上方勾选需要构建的世界观模块
              </div>
            ) : (
              WORLD_MODULES.filter((m) => selectedModules.has(m.key)).map((m) => (
                <ModuleContentEditor
                  key={m.key}
                  module={m}
                  data={worldData[m.key] ?? {}}
                  onChange={(fieldKey, value) => handleModuleDataChange(m.key, fieldKey, value)}
                />
              ))
            )}
          </div>
        )}
        {activeTab === "locations" && (
          <div>
            <AIGenerateBar
              label="AI 生成地点"
              placeholder="输入补充要求，如：需要5个以上城市、要有地下城、需要一片禁地..."
              onGenerate={handleAIGenerateLocations}
              isGenerating={aiGenerating === "locations"}
            />
            <LocationsPanel locations={locations} onUpdate={handleLocationsUpdate} />
          </div>
        )}
        {activeTab === "factions" && (
          <div>
            <AIGenerateBar
              label="AI 生成势力"
              placeholder="输入补充要求，如：需要正邪两大阵营、要有朝廷和江湖、势力间有联盟和对抗..."
              onGenerate={handleAIGenerateFactions}
              isGenerating={aiGenerating === "factions"}
            />
            <FactionsPanel factions={factions} onUpdate={handleFactionsUpdate} />
          </div>
        )}
        {activeTab === "timeline" && (
          <div>
            <AIGenerateBar
              label="AI 生成时间线"
              placeholder="输入补充要求，如：需要500年跨度、包含一场大战、要有文明兴衰..."
              onGenerate={handleAIGenerateTimeline}
              isGenerating={aiGenerating === "timeline"}
            />
            <TimelinePanel timeline={timeline} onUpdate={handleTimelineUpdate} />
          </div>
        )}
        {activeTab === "rules" && (
          <div>
            <AIGenerateBar
              label="AI 生成规则体系"
              placeholder="输入补充要求，如：需要修炼体系9个等级、要有魔法体系、需要货币体系..."
              onGenerate={handleAIGenerateRules}
              isGenerating={aiGenerating === "rules"}
            />
            <RuleSystemsPanel ruleSystems={ruleSystems} onUpdate={handleRuleSystemsUpdate} />
          </div>
        )}
      </div>
    </div>
  );
}
