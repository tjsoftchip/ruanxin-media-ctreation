// ============================================================
// Step 0 — 灵感构思：用户输入灵感 → AI 生成书名 + 简介
// ============================================================

import { useState, useEffect, useCallback, useRef } from "react";
import { Sparkles, BookOpen, Loader2, Square } from "lucide-react";
import type { NovelProject, PromptTemplate } from "../../types/novel";
import { callLLM, callLLMStreaming, buildPrompt, buildKnowledgeContext } from "./aiService";
import { INSPIRATION_PROMPT } from "./novelPrompts";
import { PromptTemplateSelector, KnowledgeSelector, TokenDisplay, OutputModeToggle, DEFAULT_TEMPLATES } from "./SharedComponents";

// ==================== Props ====================

interface StepInspirationProps {
  project: NovelProject | null;
  onUpdate: (updates: Partial<NovelProject>) => void;
  apiKey?: string;
  customPrompts?: PromptTemplate[];
}

// ==================== Component ====================

export default function StepInspiration({ project, onUpdate, apiKey, customPrompts }: StepInspirationProps) {
  // 合并自定义提示词和默认模板
  const allTemplates = customPrompts && customPrompts.length > 0
    ? (() => {
        const customIds = new Set(customPrompts.map(p => p.id));
        return [...DEFAULT_TEMPLATES.filter(t => !customIds.has(t.id)), ...customPrompts];
      })()
    : DEFAULT_TEMPLATES;
  const [inspiration, setInspiration] = useState(project?.inspiration ?? "");
  const [title, setTitle] = useState(project?.title ?? "");
  const [intro, setIntro] = useState(project?.intro ?? "");
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Shared component state
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
  const [selectedKnowledgeIds, setSelectedKnowledgeIds] = useState<Set<string>>(new Set());
  const [outputMode, setOutputMode] = useState<"streaming" | "traditional">("streaming");
  const [lastTokens, setLastTokens] = useState<{ prompt: number; completion: number; total: number } | undefined>();

  // Streaming state
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingContent, setStreamingContent] = useState("");
  const abortRef = useRef(false);

  // Cleanup on unmount — abort any in-flight streaming
  useEffect(() => {
    return () => {
      abortRef.current = true;
    };
  }, []);

  // 当 project 从外部更新时同步本地状态
  useEffect(() => {
    if (project) {
      setInspiration(project.inspiration ?? "");
      setTitle(project.title ?? "");
      setIntro(project.intro ?? "");
    }
  }, [project?.inspiration, project?.title, project?.intro]);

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
    const items = (project?.knowledge ?? []).filter((k) => k.category === "inspiration");
    setSelectedKnowledgeIds(new Set(items.map((k) => k.id)));
  }, [project?.knowledge]);
  const handleKnowledgeClearAll = useCallback(() => {
    setSelectedKnowledgeIds(new Set());
  }, []);

  // Build selected prompt content
  const getSelectedPromptContent = useCallback(() => {
    const tpl = allTemplates.find((t) => t.id === selectedTemplateId && t.category === "inspiration");
    return tpl?.content ?? INSPIRATION_PROMPT;
  }, [selectedTemplateId, allTemplates]);

  // Build filtered knowledge context
  const getKnowledgeContext = useCallback(() => {
    if (selectedKnowledgeIds.size === 0) return "";
    const allKnowledge = project?.knowledge ?? [];
    const selected = allKnowledge.filter((k) => selectedKnowledgeIds.has(k.id));
    return buildKnowledgeContext(selected);
  }, [project?.knowledge, selectedKnowledgeIds]);

  // Parse title and intro from accumulated content
  const parseResult = useCallback((text: string) => {
    const titleMatch = text.match(/【书名】\s*\n(.+?)(?:\n|$)/);
    const introMatch = text.match(/【简介】\s*\n([\s\S]+)$/);
    return {
      title: titleMatch?.[1]?.trim() ?? "",
      intro: introMatch?.[1]?.trim() ?? "",
    };
  }, []);

  // AI 生成书名 + 简介（流式，默认模式）
  const handleGenerateStreaming = useCallback(async () => {
    if (!inspiration.trim()) return;
    setGenerating(true);
    setIsStreaming(true);
    setError(null);
    setStreamingContent("");
    abortRef.current = false;

    try {
      const knowledgeContext = getKnowledgeContext();
      const prompt = buildPrompt(getSelectedPromptContent(), { inspiration: inspiration.trim() }) + knowledgeContext;
      let finalContent = "";

      await callLLMStreaming(
        [{ role: "user", content: prompt }],
        (response) => {
          // If aborted, ignore further chunks but still capture final content
          if (abortRef.current && !response.isComplete) return;

          if (response.error) {
            setError(response.error);
            return;
          }

          finalContent = response.content;
          setStreamingContent(response.content);

          // On completion, parse and apply
          if (response.isComplete) {
            const { title: newTitle, intro: newIntro } = parseResult(response.content);
            setTitle(newTitle);
            setIntro(newIntro);
            onUpdate({
              inspiration: inspiration.trim(),
              title: newTitle,
              intro: newIntro,
            });
          }
        },
        { apiKey, temperature: 0.8 }
      );
    } catch (err) {
      if (!abortRef.current) {
        setError(err instanceof Error ? err.message : "生成失败，请重试");
      }
    } finally {
      setGenerating(false);
      setIsStreaming(false);
      setStreamingContent("");
    }
  }, [inspiration, apiKey, onUpdate, parseResult, getSelectedPromptContent]);

  // Stop streaming
  const handleStop = useCallback(() => {
    abortRef.current = true;
    // The streaming callback will finalize on next complete chunk or exit
  }, []);

  // AI 生成（非流式 fallback）
  const handleGenerateNonStreaming = useCallback(async () => {
    if (!inspiration.trim()) return;
    setGenerating(true);
    setError(null);

    try {
      const knowledgeContext = getKnowledgeContext();
      const prompt = buildPrompt(getSelectedPromptContent(), { inspiration: inspiration.trim() }) + knowledgeContext;
      const res = await callLLM(
        [{ role: "user", content: prompt }],
        { apiKey, temperature: 0.8 }
      );

      if (res.error) {
        setError(res.error);
        return;
      }

      if (res.tokens) setLastTokens(res.tokens);

      const text = res.content;
      const titleMatch = text.match(/【书名】\s*\n(.+?)(?:\n|$)/);
      const introMatch = text.match(/【简介】\s*\n([\s\S]+)$/);

      const newTitle = titleMatch?.[1]?.trim() ?? "";
      const newIntro = introMatch?.[1]?.trim() ?? "";

      setTitle(newTitle);
      setIntro(newIntro);
      onUpdate({
        inspiration: inspiration.trim(),
        title: newTitle,
        intro: newIntro,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "生成失败，请重试");
    } finally {
      setGenerating(false);
    }
  }, [inspiration, apiKey, onUpdate, getSelectedPromptContent]);

  // 手动编辑后同步到 project
  const handleTitleBlur = useCallback(() => {
    onUpdate({ title });
  }, [title, onUpdate]);

  const handleIntroBlur = useCallback(() => {
    onUpdate({ intro });
  }, [intro, onUpdate]);

  // ==================== Render ====================

  return (
    <div style={styles.container}>
      {/* 标题区域 */}
      <div style={styles.header}>
        <BookOpen size={18} color="#c5a45d" />
        <h3 style={styles.headerTitle}>灵感构思</h3>
      </div>
      <p style={styles.hint}>
        描述你的小说灵感，AI 将为你生成书名和简介
      </p>

      {/* 灵感输入 */}
      <div style={styles.section}>
        <label style={styles.label}>灵感描述</label>
        <textarea
          style={styles.textarea}
          placeholder="例如：一个现代都市青年意外穿越到修仙世界，发现自己拥有读取他人记忆的能力……"
          value={inspiration}
          onChange={(e) => setInspiration(e.target.value)}
          rows={5}
        />
      </div>

      {/* 工具栏：模板选择 + 知识库 + 输出模式 */}
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <PromptTemplateSelector
          templates={allTemplates}
          selectedId={selectedTemplateId}
          onSelect={setSelectedTemplateId}
          category="inspiration"
        />
        <KnowledgeSelector
          knowledge={project?.knowledge ?? []}
          selectedIds={selectedKnowledgeIds}
          onToggle={handleKnowledgeToggle}
          onSelectAll={handleKnowledgeSelectAll}
          onClearAll={handleKnowledgeClearAll}
          category="inspiration"
        />
        <OutputModeToggle
          mode={outputMode}
          onToggle={setOutputMode}
          disabled={generating}
        />
      </div>

      {/* AI 生成按钮 */}
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <button
          style={{
            ...styles.generateBtn,
            ...(generating || !inspiration.trim() ? styles.btnDisabled : {}),
          }}
          disabled={generating || !inspiration.trim()}
          onClick={handleGenerateStreaming}
        >
          {generating ? (
            <>
              <Loader2 size={16} className="spin" style={{ marginRight: 6 }} />
              {isStreaming ? "流式生成中..." : "生成中..."}
            </>
          ) : (
            <>
              <Sparkles size={16} style={{ marginRight: 6 }} />
              AI 生成
            </>
          )}
        </button>

        {/* Stop button — visible only during streaming */}
        {isStreaming && (
          <button
            style={styles.stopBtn}
            onClick={handleStop}
            title="停止生成"
          >
            <Square size={14} />
          </button>
        )}
      </div>

      {/* Streaming preview area */}
      {isStreaming && streamingContent && (
        <div
          style={{
            ...styles.streamingPreview,
            ...(isStreaming ? styles.streamingPulse : {}),
          }}
        >
          <div style={styles.streamingLabel}>实时输出</div>
          <pre style={styles.streamingText}>{streamingContent}</pre>
        </div>
      )}

      {/* 错误提示 */}
      {error && <div style={styles.error}>{error}</div>}

      {/* 生成结果：书名 */}
      <div style={styles.section}>
        <label style={styles.label}>书名</label>
        <input
          type="text"
          style={styles.input}
          placeholder="AI 生成的书名将显示在这里"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={handleTitleBlur}
        />
      </div>

      {/* 生成结果：简介 */}
      <div style={styles.section}>
        <label style={styles.label}>简介</label>
        <textarea
          style={{ ...styles.textarea, minHeight: 120 }}
          placeholder="AI 生成的简介将显示在这里"
          value={intro}
          onChange={(e) => setIntro(e.target.value)}
          onBlur={handleIntroBlur}
          rows={6}
        />
      </div>

      {/* Token 用量 */}
      <TokenDisplay tokens={lastTokens} />
    </div>
  );
}

// ==================== Styles ====================

const styles: Record<string, React.CSSProperties> = {
  container: {
    display: "flex",
    flexDirection: "column",
    gap: 16,
    padding: 20,
    background: "rgba(13, 13, 11, 0.78)",
    border: "1px solid rgba(197, 164, 93, 0.3)",
    borderRadius: 8,
  },
  header: {
    display: "flex",
    alignItems: "center",
    gap: 8,
  },
  headerTitle: {
    margin: 0,
    color: "#c5a45d",
    fontSize: 15,
    fontWeight: 700,
  },
  hint: {
    margin: 0,
    color: "#7a7360",
    fontSize: 13,
    lineHeight: 1.5,
  },
  section: {
    display: "flex",
    flexDirection: "column",
    gap: 6,
  },
  label: {
    color: "#c5a45d",
    fontSize: 13,
    fontWeight: 600,
  },
  textarea: {
    width: "100%",
    padding: "9px 10px",
    border: "1px solid rgba(197, 164, 93, 0.28)",
    borderRadius: 5,
    background: "rgba(9, 9, 8, 0.76)",
    color: "#f2ead5",
    fontSize: 14,
    lineHeight: 1.6,
    resize: "vertical",
    fontFamily: "inherit",
    outline: "none",
    boxSizing: "border-box",
    transition: "border-color 160ms ease",
  },
  input: {
    width: "100%",
    padding: "9px 10px",
    border: "1px solid rgba(197, 164, 93, 0.28)",
    borderRadius: 5,
    background: "rgba(9, 9, 8, 0.76)",
    color: "#f2ead5",
    fontSize: 14,
    fontFamily: "inherit",
    outline: "none",
    boxSizing: "border-box",
    transition: "border-color 160ms ease",
  },
  generateBtn: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "10px 20px",
    border: "none",
    borderRadius: 6,
    background: "linear-gradient(135deg, rgba(197, 164, 93, 0.96), rgba(122, 88, 33, 0.96))",
    color: "#080807",
    fontSize: 14,
    fontWeight: 900,
    cursor: "pointer",
    transition: "opacity 160ms ease",
    minHeight: 38,
    alignSelf: "flex-start",
  },
  btnDisabled: {
    opacity: 0.45,
    cursor: "not-allowed",
  },
  stopBtn: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: 34,
    height: 34,
    border: "1px solid rgba(224, 112, 96, 0.5)",
    borderRadius: 6,
    background: "rgba(224, 112, 96, 0.15)",
    color: "#ffb5a9",
    cursor: "pointer",
    transition: "background 160ms ease",
    flexShrink: 0,
  },
  streamingPreview: {
    padding: "10px 12px",
    borderRadius: 6,
    border: "1px solid rgba(197, 164, 93, 0.35)",
    background: "rgba(197, 164, 93, 0.06)",
    maxHeight: 240,
    overflow: "auto",
  },
  streamingPulse: {
    animation: "streamPulse 1.5s ease-in-out infinite",
  },
  streamingLabel: {
    color: "#c5a45d",
    fontSize: 11,
    fontWeight: 600,
    marginBottom: 6,
    textTransform: "uppercase",
    letterSpacing: 1,
  },
  streamingText: {
    margin: 0,
    color: "#f2ead5",
    fontSize: 13,
    lineHeight: 1.6,
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
    fontFamily: "inherit",
  },
  error: {
    padding: "8px 12px",
    borderRadius: 6,
    background: "rgba(224, 112, 96, 0.12)",
    border: "1px solid rgba(224, 112, 96, 0.3)",
    color: "#ffb5a9",
    fontSize: 13,
  },
};
