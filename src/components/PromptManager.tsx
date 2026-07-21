// ============================================================
// 提示词管理组件 — 统一管理小说和有声书提示词模板
// ============================================================

import React, { useState, useCallback, useMemo } from "react";
import {
  ChevronDown,
  ChevronRight,
  Plus,
  Trash2,
  RotateCcw,
  Search,
  BookOpen,
  Mic,
  Video,
} from "lucide-react";
import type {
  PromptTemplate,
  PromptTemplateCategory,
} from "../types/novel";
import {
  PROMPT_CATEGORY_LABELS,
  NOVEL_PROMPT_CATEGORIES,
  AUDIOBOOK_PROMPT_CATEGORIES,
  VIDEOBOOK_PROMPT_CATEGORIES,
  PROMPT_CATEGORY_VARIABLES,
} from "../types/novel";
import { DEFAULT_TEMPLATES } from "./novel/SharedComponents";

// ==================== 类型 ====================

interface PromptManagerProps {
  prompts: PromptTemplate[];
  onChange: (prompts: PromptTemplate[]) => void;
}

type FilterMode = "all" | "novel" | "audiobook" | "videobook";

// ==================== 工具函数 ====================

function generateId(): string {
  return `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function getDefaultPrompt(id: string): PromptTemplate | undefined {
  return DEFAULT_TEMPLATES.find((t) => t.id === id);
}

// ==================== 主组件 ====================

export function PromptManager({ prompts, onChange }: PromptManagerProps) {
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [searchText, setSearchText] = useState("");
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set());
  const [expandedTemplates, setExpandedTemplates] = useState<Set<string>>(new Set());

  // 合并默认模板和自定义模板：自定义模板优先
  const allTemplates = useMemo(() => {
    const customIds = new Set(prompts.map((p) => p.id));
    const merged: PromptTemplate[] = [
      // 默认模板中未被自定义覆盖的
      ...DEFAULT_TEMPLATES.filter((t) => !customIds.has(t.id)),
      // 自定义模板
      ...prompts,
    ];
    return merged;
  }, [prompts]);

  // 按类别分组
  const groupedTemplates = useMemo(() => {
    const categories: PromptTemplateCategory[] =
      filterMode === "novel"
        ? NOVEL_PROMPT_CATEGORIES
        : filterMode === "audiobook"
          ? AUDIOBOOK_PROMPT_CATEGORIES
          : filterMode === "videobook"
            ? VIDEOBOOK_PROMPT_CATEGORIES
            : [...NOVEL_PROMPT_CATEGORIES, ...AUDIOBOOK_PROMPT_CATEGORIES, ...VIDEOBOOK_PROMPT_CATEGORIES];

    const groups: Record<string, PromptTemplate[]> = {};
    for (const cat of categories) {
      const items = allTemplates.filter((t) => {
        if (t.category !== cat) return false;
        if (searchText) {
          const q = searchText.toLowerCase();
          return (
            t.name.toLowerCase().includes(q) ||
            t.content.toLowerCase().includes(q)
          );
        }
        return true;
      });
      if (items.length > 0) {
        groups[cat] = items;
      }
    }
    return groups;
  }, [allTemplates, filterMode, searchText]);

  // 切换类别展开/折叠
  const toggleCategory = useCallback((cat: string) => {
    setExpandedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  }, []);

  // 切换模板展开/折叠
  const toggleTemplate = useCallback((id: string) => {
    setExpandedTemplates((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // 更新模板
  const updateTemplate = useCallback(
    (id: string, changes: Partial<PromptTemplate>) => {
      const existing = prompts.find((p) => p.id === id);
      if (existing) {
        // 更新已有的自定义模板
        onChange(prompts.map((p) => (p.id === id ? { ...p, ...changes } : p)));
      } else {
        // 从默认模板创建自定义副本
        const def = getDefaultPrompt(id);
        if (def) {
          onChange([...prompts, { ...def, ...changes, id }]);
        }
      }
    },
    [prompts, onChange]
  );

  // 删除自定义模板（恢复为默认）
  const deleteTemplate = useCallback(
    (id: string) => {
      onChange(prompts.filter((p) => p.id !== id));
    },
    [prompts, onChange]
  );

  // 新增模板
  const addTemplate = useCallback(
    (category: PromptTemplateCategory) => {
      const newTemplate: PromptTemplate = {
        id: generateId(),
        category,
        name: `自定义${PROMPT_CATEGORY_LABELS[category]}`,
        content: "",
      };
      onChange([...prompts, newTemplate]);
      // 自动展开新模板
      setExpandedTemplates((prev) => new Set(prev).add(newTemplate.id));
      setExpandedCategories((prev) => new Set(prev).add(category));
    },
    [prompts, onChange]
  );

  // 恢复全部默认
  const resetAll = useCallback(() => {
    if (confirm("确定要恢复所有提示词为默认值吗？自定义提示词将被删除。")) {
      onChange([]);
    }
  }, [onChange]);

  // 统计自定义模板数量
  const customCount = prompts.length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {/* 顶部工具栏 */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        {/* 筛选按钮 */}
        <div style={{ display: "flex", gap: 4 }}>
          {(
            [
              { key: "all", label: "全部", icon: null },
              { key: "novel", label: "小说", icon: BookOpen },
              { key: "audiobook", label: "有声书", icon: Mic },
              { key: "videobook", label: "漫剧", icon: Video },
            ] as const
          ).map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              onClick={() => setFilterMode(key)}
              style={{
                padding: "4px 10px",
                borderRadius: 6,
                border: "1px solid",
                borderColor:
                  filterMode === key
                    ? "var(--accent, #d4a853)"
                    : "rgba(255,255,255,0.1)",
                background:
                  filterMode === key
                    ? "rgba(212,168,83,0.15)"
                    : "rgba(255,255,255,0.03)",
                color:
                  filterMode === key
                    ? "var(--accent, #d4a853)"
                    : "rgba(255,255,255,0.6)",
                cursor: "pointer",
                fontSize: 12,
                display: "flex",
                alignItems: "center",
                gap: 4,
              }}
            >
              {Icon && <Icon size={12} />}
              {label}
            </button>
          ))}
        </div>

        {/* 搜索框 */}
        <div
          style={{
            position: "relative",
            flex: 1,
            minWidth: 150,
          }}
        >
          <Search
            size={12}
            style={{
              position: "absolute",
              left: 8,
              top: "50%",
              transform: "translateY(-50%)",
              opacity: 0.4,
            }}
          />
          <input
            type="text"
            placeholder="搜索提示词..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            style={{
              width: "100%",
              padding: "4px 8px 4px 24px",
              borderRadius: 6,
              border: "1px solid rgba(255,255,255,0.1)",
              background: "rgba(255,255,255,0.03)",
              color: "inherit",
              fontSize: 12,
              outline: "none",
            }}
          />
        </div>

        {/* 恢复默认按钮 */}
        <button
          onClick={resetAll}
          disabled={customCount === 0}
          style={{
            padding: "4px 10px",
            borderRadius: 6,
            border: "1px solid rgba(255,255,255,0.1)",
            background: "rgba(255,255,255,0.03)",
            color: customCount > 0 ? "rgba(255,255,255,0.6)" : "rgba(255,255,255,0.2)",
            cursor: customCount > 0 ? "pointer" : "default",
            fontSize: 12,
            display: "flex",
            alignItems: "center",
            gap: 4,
          }}
        >
          <RotateCcw size={12} />
          恢复默认
          {customCount > 0 && (
            <span style={{ opacity: 0.5 }}>({customCount})</span>
          )}
        </button>
      </div>

      {/* 提示词列表 */}
      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        {Object.entries(groupedTemplates).map(([category, templates]) => {
          const cat = category as PromptTemplateCategory;
          const isExpanded = expandedCategories.has(cat);
          const label = PROMPT_CATEGORY_LABELS[cat] || cat;
          const variables = PROMPT_CATEGORY_VARIABLES[cat] || [];

          return (
            <div key={cat}>
              {/* 类别标题 */}
              <button
                onClick={() => toggleCategory(cat)}
                style={{
                  width: "100%",
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "8px 10px",
                  borderRadius: 6,
                  border: "none",
                  background: "rgba(255,255,255,0.03)",
                  color: "rgba(255,255,255,0.8)",
                  cursor: "pointer",
                  fontSize: 13,
                  fontWeight: 500,
                  textAlign: "left",
                }}
              >
                {isExpanded ? (
                  <ChevronDown size={14} />
                ) : (
                  <ChevronRight size={14} />
                )}
                <span>{label}</span>
                <span
                  style={{
                    marginLeft: "auto",
                    fontSize: 11,
                    opacity: 0.4,
                  }}
                >
                  {templates.length} 个模板
                </span>
              </button>

              {/* 类别内容 */}
              {isExpanded && (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 6,
                    padding: "6px 0 6px 20px",
                  }}
                >
                  {/* 变量提示 */}
                  {variables.length > 0 && (
                    <div
                      style={{
                        fontSize: 11,
                        color: "rgba(255,255,255,0.35)",
                        padding: "2px 0",
                      }}
                    >
                      可用变量：{variables.map((v) => `{${v}}`).join(", ")}
                    </div>
                  )}

                  {templates.map((template) => {
                    const isTemplateExpanded = expandedTemplates.has(template.id);
                    const isDefault = DEFAULT_TEMPLATES.some(
                      (d) => d.id === template.id
                    );
                    const isCustom = prompts.some((p) => p.id === template.id);
                    const defaultMatch = getDefaultPrompt(template.id);
                    const isModified =
                      isCustom &&
                      defaultMatch &&
                      (template.name !== defaultMatch.name ||
                        template.content !== defaultMatch.content);

                    return (
                      <div
                        key={template.id}
                        style={{
                          borderRadius: 6,
                          border: "1px solid rgba(255,255,255,0.06)",
                          background: "rgba(255,255,255,0.02)",
                          overflow: "hidden",
                        }}
                      >
                        {/* 模板标题行 */}
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 6,
                            padding: "6px 10px",
                            cursor: "pointer",
                          }}
                          onClick={() => toggleTemplate(template.id)}
                        >
                          {isTemplateExpanded ? (
                            <ChevronDown size={12} />
                          ) : (
                            <ChevronRight size={12} />
                          )}
                          <span
                            style={{
                              fontSize: 12,
                              color: "rgba(255,255,255,0.75)",
                              flex: 1,
                            }}
                          >
                            {template.name}
                          </span>

                          {/* 标记 */}
                          {isDefault && !isCustom && (
                            <span
                              style={{
                                fontSize: 10,
                                padding: "1px 6px",
                                borderRadius: 4,
                                background: "rgba(212,168,83,0.15)",
                                color: "var(--accent, #d4a853)",
                              }}
                            >
                              默认
                            </span>
                          )}
                          {isModified && (
                            <span
                              style={{
                                fontSize: 10,
                                padding: "1px 6px",
                                borderRadius: 4,
                                background: "rgba(76,175,80,0.15)",
                                color: "#4caf50",
                              }}
                            >
                              已修改
                            </span>
                          )}
                          {isCustom && !defaultMatch && (
                            <span
                              style={{
                                fontSize: 10,
                                padding: "1px 6px",
                                borderRadius: 4,
                                background: "rgba(33,150,243,0.15)",
                                color: "#2196f3",
                              }}
                            >
                              自定义
                            </span>
                          )}

                          {/* 操作按钮 */}
                          <div
                            style={{ display: "flex", gap: 4 }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            {isCustom && defaultMatch && (
                              <button
                                title="恢复默认"
                                onClick={() => deleteTemplate(template.id)}
                                style={{
                                  padding: 2,
                                  borderRadius: 4,
                                  border: "none",
                                  background: "transparent",
                                  color: "rgba(255,255,255,0.4)",
                                  cursor: "pointer",
                                  display: "flex",
                                }}
                              >
                                <RotateCcw size={12} />
                              </button>
                            )}
                            {isCustom && !defaultMatch && (
                              <button
                                title="删除"
                                onClick={() => deleteTemplate(template.id)}
                                style={{
                                  padding: 2,
                                  borderRadius: 4,
                                  border: "none",
                                  background: "transparent",
                                  color: "rgba(255,80,80,0.6)",
                                  cursor: "pointer",
                                  display: "flex",
                                }}
                              >
                                <Trash2 size={12} />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* 模板编辑区 */}
                        {isTemplateExpanded && (
                          <div
                            style={{
                              padding: "6px 10px 10px",
                              display: "flex",
                              flexDirection: "column",
                              gap: 6,
                              borderTop: "1px solid rgba(255,255,255,0.04)",
                            }}
                          >
                            {/* 名称 */}
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 8,
                              }}
                            >
                              <label
                                style={{
                                  fontSize: 11,
                                  color: "rgba(255,255,255,0.4)",
                                  minWidth: 28,
                                }}
                              >
                                名称
                              </label>
                              <input
                                type="text"
                                value={template.name}
                                onChange={(e) =>
                                  updateTemplate(template.id, {
                                    name: e.target.value,
                                  })
                                }
                                style={{
                                  flex: 1,
                                  padding: "3px 6px",
                                  borderRadius: 4,
                                  border: "1px solid rgba(255,255,255,0.1)",
                                  background: "rgba(255,255,255,0.03)",
                                  color: "inherit",
                                  fontSize: 12,
                                  outline: "none",
                                }}
                              />
                            </div>

                            {/* 类别 */}
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 8,
                              }}
                            >
                              <label
                                style={{
                                  fontSize: 11,
                                  color: "rgba(255,255,255,0.4)",
                                  minWidth: 28,
                                }}
                              >
                                类别
                              </label>
                              <select
                                value={template.category}
                                onChange={(e) =>
                                  updateTemplate(template.id, {
                                    category: e.target
                                      .value as PromptTemplateCategory,
                                  })
                                }
                                style={{
                                  flex: 1,
                                  padding: "3px 6px",
                                  borderRadius: 4,
                                  border: "1px solid rgba(255,255,255,0.1)",
                                  background: "rgba(255,255,255,0.03)",
                                  color: "inherit",
                                  fontSize: 12,
                                  outline: "none",
                                }}
                              >
                                {[...NOVEL_PROMPT_CATEGORIES, ...AUDIOBOOK_PROMPT_CATEGORIES, ...VIDEOBOOK_PROMPT_CATEGORIES].map(
                                  (cat) => (
                                    <option key={cat} value={cat}>
                                      {PROMPT_CATEGORY_LABELS[cat]}
                                    </option>
                                  )
                                )}
                              </select>
                            </div>

                            {/* 内容 */}
                            <div>
                              <label
                                style={{
                                  fontSize: 11,
                                  color: "rgba(255,255,255,0.4)",
                                  display: "block",
                                  marginBottom: 4,
                                }}
                              >
                                内容
                              </label>
                              <textarea
                                value={template.content}
                                onChange={(e) =>
                                  updateTemplate(template.id, {
                                    content: e.target.value,
                                  })
                                }
                                rows={8}
                                style={{
                                  width: "100%",
                                  padding: "6px 8px",
                                  borderRadius: 4,
                                  border: "1px solid rgba(255,255,255,0.1)",
                                  background: "rgba(255,255,255,0.03)",
                                  color: "inherit",
                                  fontSize: 12,
                                  lineHeight: 1.6,
                                  resize: "vertical",
                                  outline: "none",
                                  fontFamily: "inherit",
                                  boxSizing: "border-box",
                                }}
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* 新增按钮 */}
                  <button
                    onClick={() => addTemplate(cat)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 4,
                      padding: "5px 10px",
                      borderRadius: 6,
                      border: "1px dashed rgba(255,255,255,0.1)",
                      background: "transparent",
                      color: "rgba(255,255,255,0.4)",
                      cursor: "pointer",
                      fontSize: 12,
                    }}
                  >
                    <Plus size={12} />
                    新增模板
                  </button>
                </div>
              )}
            </div>
          );
        })}

        {Object.keys(groupedTemplates).length === 0 && (
          <div
            style={{
              textAlign: "center",
              padding: 20,
              color: "rgba(255,255,255,0.3)",
              fontSize: 13,
            }}
          >
            {searchText ? "没有匹配的提示词模板" : "暂无提示词模板"}
          </div>
        )}
      </div>
    </div>
  );
}
