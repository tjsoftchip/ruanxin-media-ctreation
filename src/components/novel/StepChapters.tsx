import React, { useState, useCallback } from "react";
import { Sparkles, FileText, ChevronRight, Plus, Trash2, Loader2, PenLine, MapPin, Users, Clock, ChevronDown } from "lucide-react";
import type { NovelProject, NovelChapter, PromptTemplate, Location, Faction, TimelineEvent } from "../../types/novel";
import { callLLM, buildPrompt, buildKnowledgeContext } from "./aiService";
import { CHAPTER_PROMPT } from "./novelPrompts";
import { PromptTemplateSelector, KnowledgeSelector, TokenDisplay, DEFAULT_TEMPLATES } from "./SharedComponents";

// ============================================================
// Step 4: 章节大纲生成
// ============================================================

interface StepChaptersProps {
  project: NovelProject;
  onUpdate: (updates: Partial<NovelProject>) => void;
  apiKey: string;
  onEnterWriting: (chapterId: string) => void;
  customPrompts?: PromptTemplate[];
}

/**
 * 从 AI 输出文本中解析章节列表
 * 格式: "第X章：标题\n摘要..."
 */
function parseChaptersFromText(text: string, locations?: Location[], factions?: Faction[], timelineEvents?: TimelineEvent[]): NovelChapter[] {
  const chapterRegex =
    /第\s*([0-9一二三四五六七八九十百]+)\s*章[：:]\s*([^\n]+)\n([\s\S]*?)(?=\n第\s*[0-9一二三四五六七八九十百]+\s*章[：:]|$)/gi;
  const matches = Array.from(text.matchAll(chapterRegex));

  return matches.map((match, idx) => {
    const title = match[2].trim().replace(/[#*]/g, "");
    const chapterText = match[3].trim();

    // 分离摘要与世界观关联字段（用 --- 分隔）
    const parts = chapterText.split("---");
    const summary = parts[0].trim() || "待补充摘要...";
    const worldSection = parts.length > 1 ? parts.slice(1).join("\n") : chapterText;

    // 解析世界观关联字段
    let mainLocationId: string | undefined;
    let involvedFactionIds: string[] | undefined;
    let timelineEventId: string | undefined;
    let storyDate: { year: number; display: string } | undefined;

    const locMatch = worldSection.match(/(?:主要)?地点[：:]\s*(.+)/);
    if (locMatch && locations) {
      const name = locMatch[1].trim();
      const found = locations.find(
        (l) => l.name === name || l.name.includes(name) || name.includes(l.name)
      );
      if (found) mainLocationId = found.id;
    }

    const facMatch = worldSection.match(/(?:涉及)?势力[：:]\s*(.+)/);
    if (facMatch && factions) {
      const names = facMatch[1].split(/[,，、]/).map((s) => s.trim()).filter(Boolean);
      involvedFactionIds = names
        .map((n) => {
          const found = factions.find(
            (f) => f.name === n || f.name.includes(n) || n.includes(f.name)
          );
          return found?.id;
        })
        .filter(Boolean) as string[];
      if (involvedFactionIds.length === 0) involvedFactionIds = undefined;
    }

    const tlMatch = worldSection.match(/时间[线：:]\s*(.+)/);
    if (tlMatch && timelineEvents) {
      const name = tlMatch[1].trim();
      const found = timelineEvents.find(
        (e) => e.title === name || e.title.includes(name) || name.includes(e.title)
      );
      if (found) timelineEventId = found.id;
    }

    const dateMatch = worldSection.match(/(?:故事)?(?:时间|日期)[：:]\s*(.+)/);
    if (dateMatch) {
      const display = dateMatch[1].trim();
      if (display) storyDate = { year: 0, display };
    }

    return {
      id: crypto.randomUUID?.() ?? Math.random().toString(36).slice(2, 11),
      title: title || `第${idx + 1}章`,
      summary,
      content: "",
      order: idx,
      mainLocationId,
      involvedFactionIds,
      timelineEventId,
      storyDate,
    };
  });
}

/** 格式化角色列表供 prompt 使用 */
function formatCharacters(characters: NovelProject["characters"]): string {
  if (!characters || characters.length === 0) return "（未提供角色信息）";
  return characters
    .map(
      (c) =>
        `${c.name}（${c.gender}，${c.age}岁，${c.role}）— ${c.personality}`
    )
    .join("\n");
}

const StepChapters: React.FC<StepChaptersProps> = ({
  project,
  onUpdate,
  apiKey,
  onEnterWriting,
  customPrompts,
}) => {
  // 合并自定义提示词和默认模板
  const allTemplates = customPrompts && customPrompts.length > 0
    ? (() => {
        const customIds = new Set(customPrompts.map(p => p.id));
        return [...DEFAULT_TEMPLATES.filter(t => !customIds.has(t.id)), ...customPrompts];
      })()
    : DEFAULT_TEMPLATES;

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Shared component state
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
  const [selectedKnowledgeIds, setSelectedKnowledgeIds] = useState<Set<string>>(new Set());
  const [lastTokens, setLastTokens] = useState<{ prompt: number; completion: number; total: number } | undefined>();

  // Knowledge toggle handlers
  const handleKnowledgeToggle = useCallback((id: string) => {
    setSelectedKnowledgeIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const handleKnowledgeSelectAll = useCallback(() => {
    const items = (project.knowledge ?? []).filter((k) => k.category === "chapter");
    setSelectedKnowledgeIds(new Set(items.map((k) => k.id)));
  }, [project.knowledge]);
  const handleKnowledgeClearAll = useCallback(() => {
    setSelectedKnowledgeIds(new Set());
  }, []);

  // Build selected prompt content
  const getSelectedPromptContent = useCallback(() => {
    const tpl = allTemplates.find((t) => t.id === selectedTemplateId && t.category === "chapter");
    return tpl?.content ?? CHAPTER_PROMPT;
  }, [selectedTemplateId, allTemplates]);

  // ---- 格式化世界观数据供 prompt 使用 ----
  function formatWorldData(): string {
    const lines: string[] = [];
    if (project.locations && project.locations.length > 0) {
      lines.push("## 地点列表");
      project.locations.forEach((l) => lines.push(`- ${l.name}${l.type ? `（${l.type}）` : ""}${l.description ? `: ${l.description}` : ""}`));
      lines.push("");
    }
    if (project.factions && project.factions.length > 0) {
      lines.push("## 势力列表");
      project.factions.forEach((f) => lines.push(`- ${f.name}${f.type ? `（${f.type}）` : ""}${f.description ? `: ${f.description}` : ""}`));
      lines.push("");
    }
    if (project.timeline?.events && project.timeline.events.length > 0) {
      lines.push("## 时间线事件");
      project.timeline.events.forEach((e) => lines.push(`- ${e.title}${e.date?.display ? `（${e.date.display}）` : ""}${e.description ? `: ${e.description}` : ""}`));
      lines.push("");
    }
    return lines.join("\n").trim() || "（未设置世界观设定）";
  }

  // ---- AI 生成章节 ----
  const handleGenerate = useCallback(async () => {
    if (!project.outline) {
      setError("请先生成小说大纲，作为章节拆解的基础。");
      return;
    }
    setLoading(true);
    setError(null);

    try {
      const knowledgeContext = selectedKnowledgeIds.size > 0
        ? buildKnowledgeContext((project.knowledge ?? []).filter((k) => selectedKnowledgeIds.has(k.id)))
        : buildKnowledgeContext(project.knowledge ?? []);

      const prompt = buildPrompt(getSelectedPromptContent(), {
        title: project.title || "未命名小说",
        outline: project.outline,
        characters: formatCharacters(project.characters),
        worldData: formatWorldData(),
      }) + knowledgeContext;

      const result = await callLLM(
        [{ role: "user", content: prompt }],
        { apiKey, temperature: 0.7 }
      );

      if (result.error) {
        setError(`生成失败: ${result.error}`);
        return;
      }

      if (result.tokens) setLastTokens(result.tokens);

      const parsed = parseChaptersFromText(result.content, project.locations, project.factions, project.timeline?.events);
      if (parsed.length === 0) {
        setError("未能识别到章节格式，请确保 AI 输出包含「第X章：」字样。");
        return;
      }

      onUpdate({ chapters: parsed });
    } catch (err) {
      setError(err instanceof Error ? err.message : "生成过程中发生错误");
    } finally {
      setLoading(false);
    }
  }, [project.title, project.outline, project.characters, project.locations, project.factions, project.timeline, apiKey, onUpdate, getSelectedPromptContent]);

  const sortedChapters = [...project.chapters].sort((a, b) => a.order - b.order);

  // ---- 续写章节 ----
  const handleContinue = useCallback(async () => {
    if (sortedChapters.length === 0) {
      setError("请先生成初始章节，再使用续写功能。");
      return;
    }
    setLoading(true);
    setError(null);

    try {
      // 使用最后5章作为上下文
      const lastChapters = sortedChapters.slice(-5);
      const contextText = lastChapters
        .map((c) => `第${c.order + 1}章：${c.title}\n${c.summary}`)
        .join("\n\n");

      const worldSection = formatWorldData();

      const continuePrompt = `你是一位专业的小说章节规划师。以下是已有的章节大纲，请继续规划后续章节（5-10章）。

已有章节：
${contextText}

小说大纲：
${project.outline || "（无大纲）"}

角色列表：
${formatCharacters(project.characters)}

${worldSection ? `\n世界观设定：\n${worldSection}\n` : ""}

请继续规划后续章节，格式为：
第X章：章节标题
章节摘要内容...
---
地点：主要场景
势力：涉及势力1, 涉及势力2
时间线：关联时间线事件
故事时间：故事内时间

注意：
- 章节序号请从第${sortedChapters.length + 1}章开始。
- 每个章节后面的世界观关联字段为可选，如不明确可留空`;

      const result = await callLLM(
        [{ role: "user", content: continuePrompt }],
        { apiKey, temperature: 0.7 }
      );

      if (result.error) {
        setError(`续写失败: ${result.error}`);
        return;
      }

      const parsed = parseChaptersFromText(result.content, project.locations, project.factions, project.timeline?.events);
      if (parsed.length === 0) {
        setError("未能识别到章节格式，请确保 AI 输出包含「第X章：」字样。");
        return;
      }

      // 追加到现有章节，重新编号
      const newChapters = parsed.map((ch, idx) => ({
        ...ch,
        order: sortedChapters.length + idx,
      }));
      onUpdate({ chapters: [...project.chapters, ...newChapters] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "续写过程中发生错误");
    } finally {
      setLoading(false);
    }
  }, [sortedChapters, project.outline, project.characters, project.chapters, project.locations, project.factions, project.timeline, apiKey, onUpdate]);

  // ---- 手动添加章节 ----
  const handleAddChapter = useCallback(() => {
    const nextOrder = project.chapters.length;
    const newChapter: NovelChapter = {
      id: crypto.randomUUID?.() ?? Math.random().toString(36).slice(2, 11),
      title: `第${nextOrder + 1}章`,
      summary: "",
      content: "",
      order: nextOrder,
    };
    onUpdate({ chapters: [...project.chapters, newChapter] });
  }, [project.chapters, onUpdate]);

  // ---- 删除章节 ----
  const handleDeleteChapter = useCallback(
    (chapterId: string) => {
      const remaining = project.chapters
        .filter((c) => c.id !== chapterId)
        .map((c, idx) => ({ ...c, order: idx }));
      onUpdate({ chapters: remaining });
    },
    [project.chapters, onUpdate]
  );

  // ---- 更新章节字段 ----
  const handleUpdateChapter = useCallback(
    (chapterId: string, field: "title" | "summary", value: string) => {
      const updated = project.chapters.map((c) =>
        c.id === chapterId ? { ...c, [field]: value } : c
      );
      onUpdate({ chapters: updated });
    },
    [project.chapters, onUpdate]
  );

  // ---- 更新章节多字段 ----
  const handleUpdateChapterFields = useCallback(
    (chapterId: string, updates: Partial<NovelChapter>) => {
      const updated = project.chapters.map((c) =>
        c.id === chapterId ? { ...c, ...updates } : c
      );
      onUpdate({ chapters: updated });
    },
    [project.chapters, onUpdate]
  );

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 20,
        height: "100%",
        overflow: "hidden",
      }}
    >
      {/* ---- 顶部操作栏 ---- */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexShrink: 0,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <FileText size={18} style={{ color: "#c5a45d" }} />
          <span style={{ fontSize: 15, fontWeight: 700, color: "#ece6d2" }}>
            章节大纲
          </span>
          {sortedChapters.length > 0 && (
            <span
              style={{
                fontSize: 11,
                color: "rgba(197,164,93,0.6)",
                marginLeft: 4,
              }}
            >
              共 {sortedChapters.length} 章
            </span>
          )}
        </div>

        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <PromptTemplateSelector
            templates={allTemplates}
            selectedId={selectedTemplateId}
            onSelect={setSelectedTemplateId}
            category="chapter"
          />
          <KnowledgeSelector
            knowledge={project.knowledge ?? []}
            selectedIds={selectedKnowledgeIds}
            onToggle={handleKnowledgeToggle}
            onSelectAll={handleKnowledgeSelectAll}
            onClearAll={handleKnowledgeClearAll}
            category="chapter"
          />
          <button
            onClick={handleAddChapter}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 5,
              padding: "6px 14px",
              fontSize: 12,
              fontWeight: 600,
              borderRadius: 8,
              border: "1px solid rgba(197,164,93,0.25)",
              background: "rgba(197,164,93,0.08)",
              color: "#c5a45d",
              cursor: "pointer",
              transition: "all 0.15s",
            }}
          >
            <Plus size={13} />
            手动加章
          </button>

          {sortedChapters.length > 0 && (
            <button
              onClick={handleContinue}
              disabled={loading}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 5,
                padding: "6px 14px",
                fontSize: 12,
                fontWeight: 600,
                borderRadius: 8,
                border: "1px solid rgba(197,164,93,0.25)",
                background: "rgba(197,164,93,0.08)",
                color: "#c5a45d",
                cursor: loading ? "not-allowed" : "pointer",
                transition: "all 0.15s",
              }}
            >
              <ChevronRight size={13} />
              续写章节
            </button>
          )}

          <button
            onClick={handleGenerate}
            disabled={loading}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 5,
              padding: "6px 16px",
              fontSize: 12,
              fontWeight: 700,
              borderRadius: 8,
              border: "none",
              background: loading
                ? "rgba(197,164,93,0.15)"
                : "linear-gradient(135deg, #c5a45d 0%, #a8893f 100%)",
              color: loading ? "rgba(197,164,93,0.5)" : "#080807",
              cursor: loading ? "not-allowed" : "pointer",
              transition: "all 0.15s",
            }}
          >
            {loading ? (
              <Loader2 size={13} style={{ animation: "spin 1s linear infinite" }} />
            ) : (
              <Sparkles size={13} />
            )}
            {loading ? "生成中..." : "AI 生成章节"}
          </button>
        </div>
      </div>

      {/* Token 用量 */}
      <TokenDisplay tokens={lastTokens} />

      {/* ---- 错误提示 ---- */}
      {error && (
        <div
          style={{
            padding: "10px 14px",
            fontSize: 12,
            color: "#e8a0a0",
            background: "rgba(232,80,80,0.1)",
            border: "1px solid rgba(232,80,80,0.2)",
            borderRadius: 8,
            flexShrink: 0,
          }}
        >
          {error}
        </div>
      )}

      {/* ---- 章节列表 ---- */}
      <div
        style={{
          flex: 1,
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: 10,
          paddingRight: 4,
        }}
      >
        {sortedChapters.length === 0 ? (
          <div
            style={{
              flex: 1,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              color: "rgba(197,164,93,0.3)",
              gap: 12,
            }}
          >
            <FileText size={48} strokeWidth={1} />
            <span style={{ fontSize: 13, fontWeight: 600 }}>
              尚未生成章节大纲
            </span>
            <span style={{ fontSize: 11, color: "rgba(197,164,93,0.25)" }}>
              点击"AI 生成章节"或手动添加章节
            </span>
          </div>
        ) : (
          sortedChapters.map((chapter, idx) => (
            <div
              key={chapter.id}
              style={{
                background: "rgba(197,164,93,0.04)",
                border: "1px solid rgba(197,164,93,0.12)",
                borderRadius: 10,
                padding: "14px 16px",
                display: "flex",
                flexDirection: "column",
                gap: 10,
                transition: "border-color 0.15s",
              }}
              onMouseEnter={(e) => {
                (e.currentTarget as HTMLDivElement).style.borderColor =
                  "rgba(197,164,93,0.3)";
              }}
              onMouseLeave={(e) => {
                (e.currentTarget as HTMLDivElement).style.borderColor =
                  "rgba(197,164,93,0.12)";
              }}
            >
              {/* 章节标题行 */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                }}
              >
                <span
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 7,
                    background: "rgba(197,164,93,0.1)",
                    color: "#c5a45d",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 11,
                    fontWeight: 700,
                    flexShrink: 0,
                  }}
                >
                  {idx + 1}
                </span>

                <input
                  value={chapter.title}
                  onChange={(e) =>
                    handleUpdateChapter(chapter.id, "title", e.target.value)
                  }
                  placeholder="章节标题"
                  style={{
                    flex: 1,
                    background: "transparent",
                    border: "none",
                    outline: "none",
                    fontSize: 14,
                    fontWeight: 700,
                    color: "#ece6d2",
                    padding: 0,
                  }}
                />

                <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
                  <button
                    onClick={() => onEnterWriting(chapter.id)}
                    title="进入写作"
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 4,
                      padding: "5px 12px",
                      fontSize: 11,
                      fontWeight: 600,
                      borderRadius: 7,
                      border: "none",
                      background: "rgba(197,164,93,0.15)",
                      color: "#c5a45d",
                      cursor: "pointer",
                      transition: "all 0.15s",
                    }}
                  >
                    <PenLine size={12} />
                    写作
                    <ChevronRight size={12} />
                  </button>

                  <button
                    onClick={() => handleDeleteChapter(chapter.id)}
                    title="删除章节"
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      width: 28,
                      height: 28,
                      borderRadius: 7,
                      border: "none",
                      background: "transparent",
                      color: "rgba(232,80,80,0.4)",
                      cursor: "pointer",
                      transition: "all 0.15s",
                    }}
                    onMouseEnter={(e) => {
                      (e.currentTarget as HTMLButtonElement).style.color =
                        "#e85050";
                      (e.currentTarget as HTMLButtonElement).style.background =
                        "rgba(232,80,80,0.1)";
                    }}
                    onMouseLeave={(e) => {
                      (e.currentTarget as HTMLButtonElement).style.color =
                        "rgba(232,80,80,0.4)";
                      (e.currentTarget as HTMLButtonElement).style.background =
                        "transparent";
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>

              {/* 章节摘要 */}
              <textarea
                value={chapter.summary}
                onChange={(e) =>
                  handleUpdateChapter(chapter.id, "summary", e.target.value)
                }
                placeholder="章节摘要 / 情节走向..."
                rows={3}
                style={{
                  width: "100%",
                  background: "rgba(0,0,0,0.2)",
                  border: "1px solid rgba(197,164,93,0.08)",
                  borderRadius: 7,
                  padding: "8px 10px",
                  fontSize: 12,
                  color: "rgba(236,230,210,0.7)",
                  lineHeight: 1.6,
                  resize: "vertical",
                  outline: "none",
                  fontFamily: "inherit",
                }}
              />

              {/* 世界关联编辑器 */}
              <ChapterWorldRelation
                chapter={chapter}
                project={project}
                onUpdate={(updates) => handleUpdateChapterFields(chapter.id, updates)}
              />
            </div>
          ))
        )}
      </div>

      {/* spin 动画 */}
      <style>{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
};

// ==================== 章节世界关联编辑器 ====================

function ChapterWorldRelation({
  chapter,
  project,
  onUpdate,
}: {
  chapter: NovelChapter;
  project: NovelProject;
  onUpdate: (updates: Partial<NovelChapter>) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const locations = project.locations ?? [];
  const factions = project.factions ?? [];
  const timelineEvents = project.timeline?.events ?? [];

  const hasRelations = chapter.mainLocationId || (chapter.involvedFactionIds && chapter.involvedFactionIds.length > 0) || chapter.timelineEventId || chapter.storyDate;

  return (
    <div style={{ marginTop: 4 }}>
      <button
        onClick={() => setExpanded(!expanded)}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          padding: "4px 8px",
          background: "transparent",
          border: "none",
          color: hasRelations ? "#c5a45d" : "#7a7360",
          fontSize: 11,
          cursor: "pointer",
        }}
      >
        {expanded ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
        <MapPin size={10} />
        世界关联
        {hasRelations && <span style={{ fontSize: 10, color: "#4ade80" }}>●</span>}
      </button>
      {expanded && (
        <div style={{
          padding: "8px 10px",
          background: "rgba(0,0,0,0.15)",
          borderRadius: 6,
          marginTop: 4,
          display: "flex",
          flexDirection: "column",
          gap: 8,
        }}>
          {/* 主要地点 */}
          {locations.length > 0 && (
            <div>
              <label style={{ fontSize: 11, color: "#a09880", marginBottom: 3, display: "flex", alignItems: "center", gap: 4 }}>
                <MapPin size={10} /> 主要地点
              </label>
              <select
                value={chapter.mainLocationId || ""}
                onChange={(e) => onUpdate({ mainLocationId: e.target.value || undefined })}
                style={{ width: "100%", padding: "4px 6px", background: "rgba(9,9,8,0.5)", border: "1px solid rgba(197,164,93,0.1)", borderRadius: 4, color: "#ece6d2", fontSize: 11 }}
              >
                <option value="">未指定</option>
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>{loc.name}</option>
                ))}
              </select>
            </div>
          )}

          {/* 涉及势力 */}
          {factions.length > 0 && (
            <div>
              <label style={{ fontSize: 11, color: "#a09880", marginBottom: 3, display: "flex", alignItems: "center", gap: 4 }}>
                <Users size={10} /> 涉及势力
              </label>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                {factions.map((f) => {
                  const selected = chapter.involvedFactionIds?.includes(f.id) ?? false;
                  return (
                    <button
                      key={f.id}
                      onClick={() => {
                        const current = chapter.involvedFactionIds ?? [];
                        onUpdate({
                          involvedFactionIds: selected
                            ? current.filter((id) => id !== f.id)
                            : [...current, f.id],
                        });
                      }}
                      style={{
                        padding: "2px 8px",
                        borderRadius: 10,
                        border: `1px solid ${selected ? "rgba(197,164,93,0.4)" : "rgba(197,164,93,0.1)"}`,
                        background: selected ? "rgba(197,164,93,0.15)" : "transparent",
                        color: selected ? "#c5a45d" : "#7a7360",
                        fontSize: 10,
                        cursor: "pointer",
                      }}
                    >
                      {f.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 关联时间线事件 */}
          {timelineEvents.length > 0 && (
            <div>
              <label style={{ fontSize: 11, color: "#a09880", marginBottom: 3, display: "flex", alignItems: "center", gap: 4 }}>
                <Clock size={10} /> 时间线事件
              </label>
              <select
                value={chapter.timelineEventId || ""}
                onChange={(e) => onUpdate({ timelineEventId: e.target.value || undefined })}
                style={{ width: "100%", padding: "4px 6px", background: "rgba(9,9,8,0.5)", border: "1px solid rgba(197,164,93,0.1)", borderRadius: 4, color: "#ece6d2", fontSize: 11 }}
              >
                <option value="">未指定</option>
                {timelineEvents.map((evt) => (
                  <option key={evt.id} value={evt.id}>{evt.title}</option>
                ))}
              </select>
            </div>
          )}

          {/* 故事时间 */}
          <div>
            <label style={{ fontSize: 11, color: "#a09880", marginBottom: 3 }}>故事内时间</label>
            <input
              type="text"
              value={chapter.storyDate?.display || ""}
              onChange={(e) => onUpdate({ storyDate: e.target.value ? { year: 0, display: e.target.value } : undefined })}
              placeholder="如：第三纪元春季"
              style={{ width: "100%", padding: "4px 6px", background: "rgba(9,9,8,0.5)", border: "1px solid rgba(197,164,93,0.1)", borderRadius: 4, color: "#ece6d2", fontSize: 11 }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default StepChapters;
