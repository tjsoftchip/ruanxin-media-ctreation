// ============================================================
// 步骤 3：大纲生成
// 根据书名、简介、角色列表生成小说大纲
// 支持：AI生成、续写、选中文本AI编辑、AI历史记录
// ============================================================

import { useState, useCallback, useRef, useEffect } from "react";
import { Sparkles, FileText, Loader2, Square, Play, RefreshCw, BookOpen, X } from "lucide-react";
import type { NovelProject, PromptTemplate, AIHistoryRecord } from "../../types/novel";
import { OUTLINE_PROMPT } from "./novelPrompts";
import { callLLM, callLLMStreaming, buildPrompt, buildKnowledgeContext } from "./aiService";
import { PromptTemplateSelector, KnowledgeSelector, TokenDisplay, OutputModeToggle, DEFAULT_TEMPLATES } from "./SharedComponents";

interface StepOutlineProps {
  project: NovelProject;
  onUpdate: (updates: Partial<NovelProject>) => void;
  apiKey: string;
  customPrompts?: PromptTemplate[];
}

export default function StepOutline({ project, onUpdate, apiKey, customPrompts }: StepOutlineProps) {
  // 合并自定义提示词和默认模板
  const allTemplates = customPrompts && customPrompts.length > 0
    ? (() => {
        const customIds = new Set(customPrompts.map(p => p.id));
        return [...DEFAULT_TEMPLATES.filter(t => !customIds.has(t.id)), ...customPrompts];
      })()
    : DEFAULT_TEMPLATES;

  const [isGenerating, setIsGenerating] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingContent, setStreamingContent] = useState("");
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const outlineRef = useRef(project.outline);
  const streamingRef = useRef(isStreaming);
  outlineRef.current = project.outline;
  streamingRef.current = isStreaming;

  // Shared component state
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
  const [selectedKnowledgeIds, setSelectedKnowledgeIds] = useState<Set<string>>(new Set());
  const [outputMode, setOutputMode] = useState<"streaming" | "traditional">("streaming");
  const [lastTokens, setLastTokens] = useState<{ prompt: number; completion: number; total: number } | undefined>();

  // 选中文本 AI 编辑状态
  const [selection, setSelection] = useState<{ start: number; end: number; text: string } | null>(null);
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const [selectionMenuPos, setSelectionMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [editMenuOpen, setEditMenuOpen] = useState(false);
  const [editMenuPrompt, setEditMenuPrompt] = useState("");
  const [editMenuLoading, setEditMenuLoading] = useState(false);

  // AI 历史
  const [aiHistory, setAiHistory] = useState<AIHistoryRecord[]>([]);
  const [showHistory, setShowHistory] = useState(false);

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
    const items = (project.knowledge ?? []).filter((k) => k.category === "outline");
    setSelectedKnowledgeIds(new Set(items.map((k) => k.id)));
  }, [project.knowledge]);
  const handleKnowledgeClearAll = useCallback(() => {
    setSelectedKnowledgeIds(new Set());
  }, []);

  // Build selected prompt content
  const getSelectedPromptContent = useCallback(() => {
    const tpl = allTemplates.find((t) => t.id === selectedTemplateId && t.category === "outline");
    return tpl?.content ?? OUTLINE_PROMPT;
  }, [selectedTemplateId, allTemplates]);

  // Build filtered knowledge context
  const getKnowledgeContext = useCallback(() => {
    if (selectedKnowledgeIds.size === 0) return buildKnowledgeContext(project.knowledge ?? []);
    const selected = (project.knowledge ?? []).filter((k) => selectedKnowledgeIds.has(k.id));
    return buildKnowledgeContext(selected);
  }, [project.knowledge, selectedKnowledgeIds]);

  // 记录 AI 历史
  const recordHistory = useCallback((prompt: string, content: string, operation: string) => {
    const record: AIHistoryRecord = {
      id: `h-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      chapterId: "outline",
      timestamp: Date.now(),
      prompt: prompt.substring(0, 500),
      generatedContent: content.substring(0, 1000),
      modelConfig: { modelName: "LLM", provider: "openai-compatible" },
      metadata: { operationType: operation },
    };
    setAiHistory((prev) => [record, ...prev]);
  }, []);

  // 通用流式调用逻辑
  const streamOutline = useCallback(async (prompt: string, operation: string, appendMode: boolean = false) => {
    if (!apiKey) {
      setError("请先配置 API Key");
      return;
    }

    setIsGenerating(true);
    setIsStreaming(true);
    if (!appendMode) setStreamingContent("");
    setError(null);
    abortRef.current = false;

    try {
      const messages = [{ role: "user" as const, content: prompt }];
      let finalContent = "";
      let streamError: string | null = null;

      await callLLMStreaming(
        messages,
        (response) => {
          if (abortRef.current) return;
          if (response.error) {
            streamError = response.error;
            return;
          }
          if (response.isStreaming) {
            if (appendMode) {
              setStreamingContent((project.outline || "") + "\n\n" + response.content);
            } else {
              setStreamingContent(response.content);
            }
          }
          if (response.isComplete) {
            finalContent = response.content;
          }
        },
        { apiKey, temperature: 0.7 }
      );

      // 流式失败回退到非流式
      if (streamError) {
        console.warn("流式调用失败，回退到非流式:", streamError);
        if (!appendMode) setStreamingContent("");
        setIsStreaming(false);

        const response = await callLLM(messages, { apiKey, temperature: 0.7 });
        if (response.tokens) setLastTokens(response.tokens);
        if (response.error) {
          setError(response.error);
          return;
        }
        finalContent = response.content;
      }

      if (!abortRef.current && finalContent) {
        const fullContent = appendMode
          ? (project.outline || "") + "\n\n" + finalContent
          : finalContent;
        onUpdate({ outline: fullContent });
        setStreamingContent("");
        recordHistory(prompt, fullContent, operation);
      }
    } catch (err) {
      if (!abortRef.current) {
        setError(err instanceof Error ? err.message : "大纲生成失败");
      }
    } finally {
      setIsGenerating(false);
      setIsStreaming(false);
    }
  }, [apiKey, project.title, project.intro, project.characters, project.knowledge, project.outline, onUpdate, recordHistory]);

  // AI 生成大纲
  const handleGenerate = useCallback(async () => {
    const charactersText = project.characters.length > 0
      ? project.characters
          .map((c) => `${c.name}（${c.role}，${c.gender}，${c.age}）：${c.personality}`)
          .join("\n")
      : "（暂无角色）";

    const knowledgeContext = getKnowledgeContext();

    const prompt = buildPrompt(getSelectedPromptContent(), {
      title: project.title || "未命名",
      intro: project.intro || "暂无简介",
      characters: charactersText,
    }) + knowledgeContext;

    await streamOutline(prompt, "AI 生成大纲", false);
  }, [project.characters, project.title, project.intro, getKnowledgeContext, getSelectedPromptContent, streamOutline]);

  // 重新生成大纲
  const handleRegenerate = useCallback(async () => {
    if (!project.outline?.trim()) {
      // 没有现有大纲，直接走生成
      await handleGenerate();
      return;
    }

    const charactersText = project.characters.length > 0
      ? project.characters
          .map((c) => `${c.name}（${c.role}，${c.gender}，${c.age}）：${c.personality}`)
          .join("\n")
      : "（暂无角色）";

    const knowledgeContext = getKnowledgeContext();

    const prompt = buildPrompt(getSelectedPromptContent(), {
      title: project.title || "未命名",
      intro: project.intro || "暂无简介",
      characters: charactersText,
    }) + knowledgeContext + `\n\n注意：请重新生成一份全新的大纲，不要参考以下旧大纲的内容，但要确保结构完整。\n\n旧大纲（仅供参考结构，不要照搬）：\n${project.outline}`;

    await streamOutline(prompt, "重新生成大纲", false);
  }, [project.outline, project.characters, project.title, project.intro, getKnowledgeContext, getSelectedPromptContent, streamOutline, handleGenerate]);

  // 续写大纲（从当前大纲末尾继续）
  const handleContinueWriting = useCallback(async () => {
    if (!project.outline?.trim()) return;

    const charactersText = project.characters.length > 0
      ? project.characters
          .map((c) => `${c.name}（${c.role}，${c.gender}，${c.age}）：${c.personality}`)
          .join("\n")
      : "（暂无角色）";

    const knowledgeContext = getKnowledgeContext();

    const prompt = `请继续扩写以下小说大纲，从已有大纲的末尾自然衔接，补充后续章节的规划。保持与已有大纲一致的格式和风格。

## 小说信息
书名：${project.title || "未命名"}
简介：${project.intro || "暂无简介"}
角色列表：
${charactersText}

## 已有大纲（请从末尾继续）
${project.outline.slice(-2000)}

## 要求
1. 从已有大纲的末尾自然衔接，不要重复已有内容
2. 保持相同的格式风格（章节编号、起承转合结构）
3. 补充 5-10 章的规划，推进故事走向高潮和结局
${knowledgeContext}`;

    await streamOutline(prompt, "AI 续写大纲", true);
  }, [project.outline, project.characters, project.title, project.intro, getKnowledgeContext, streamOutline]);

  // 停止生成
  const handleStop = useCallback(() => {
    abortRef.current = true;
    if (streamingContent) {
      onUpdate({ outline: streamingContent });
    }
    setIsGenerating(false);
    setIsStreaming(false);
    setStreamingContent("");
  }, [streamingContent, onUpdate]);

  // 通过 selectionchange 追踪 textarea 中的选中状态（不受 React 合成事件影响）
  const savedSelectionRef = useRef<{ start: number; end: number } | null>(null);
  useEffect(() => {
    const handler = () => {
      const ta = textareaRef.current;
      if (!ta || streamingRef.current) return;
      if (ta.selectionStart !== ta.selectionEnd) {
        savedSelectionRef.current = { start: ta.selectionStart, end: ta.selectionEnd };
      } else {
        savedSelectionRef.current = null;
      }
    };
    document.addEventListener("selectionchange", handler);
    return () => document.removeEventListener("selectionchange", handler);
  }, []);

  // 工具栏选中编辑/删除（使用 pointerDown 捕获选中范围，避免按钮点击导致焦点丢失）
  const pointerDownSelRef = useRef<{ start: number; end: number } | null>(null);
  const captureSelection = useCallback(() => {
    const ta = textareaRef.current;
    if (ta && ta.selectionStart !== ta.selectionEnd) {
      pointerDownSelRef.current = { start: ta.selectionStart, end: ta.selectionEnd };
    } else {
      pointerDownSelRef.current = null;
    }
  }, []);
  const handleToolbarEdit = useCallback(() => {
    const sel = pointerDownSelRef.current;
    if (!sel || streamingRef.current) return;
    const current = outlineRef.current || "";
    const selectedText = current.substring(sel.start, sel.end);
    pointerDownSelRef.current = null;
    setSelection({ start: sel.start, end: sel.end, text: selectedText });
    setSelectionMenuPos(null);
    setEditMenuOpen(true);
    setEditMenuPrompt("");
  }, []);
  const handleToolbarDelete = useCallback(() => {
    const sel = pointerDownSelRef.current;
    if (!sel || streamingRef.current) return;
    const currentOutline = outlineRef.current || "";
    const newOutline = currentOutline.substring(0, sel.start) + currentOutline.substring(sel.end);
    pointerDownSelRef.current = null;
    onUpdate({ outline: newOutline });
    setSelection(null);
    setSelectionMenuPos(null);
    setEditMenuOpen(false);
  }, [onUpdate]);

  // AI 编辑选中文本（通过 ref 避免闭包过期）
  const handleAIEdit = useCallback(async (instruction: string) => {
    const sel = selectionRef.current;
    if (!sel || !sel.text.trim()) return;
    setEditMenuLoading(true);
    try {
      const response = await callLLM(
        [
          {
            role: "system",
            content: "你是一位专业的小说大纲编辑。请根据用户的指令修改以下大纲文本。只输出修改后的文本，不要添加任何解释。"
          },
          {
            role: "user",
            content: `请修改以下大纲文本，要求：${instruction}\n\n原文：\n${sel.text}`
          }
        ],
        { apiKey, temperature: 0.5 }
      );
      if (response.error) throw new Error(response.error);
      const newText = response.content.trim();
      if (newText) {
        const current = outlineRef.current || "";
        const newOutline = current.substring(0, sel.start) + newText + current.substring(sel.end);
        onUpdate({ outline: newOutline });
        recordHistory(`编辑选中: ${instruction}`, newOutline, "AI 编辑大纲");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI编辑失败");
    } finally {
      setEditMenuLoading(false);
      setEditMenuOpen(false);
      setSelection(null);
      setSelectionMenuPos(null);
    }
  }, [apiKey, onUpdate, recordHistory]);

  // 显示流式内容或已保存内容
  const displayValue = isStreaming && streamingContent ? streamingContent : project.outline;
  const hasOutline = !!project.outline?.trim();

  return (
    <div className="step-outline" style={styles.container}>
      {/* 标题栏 */}
      <div style={styles.header}>
        <div style={styles.titleRow}>
          <FileText size={20} style={{ color: "#c5a45d" }} />
          <h2 style={styles.title}>小说大纲</h2>
        </div>
        <p style={styles.subtitle}>
          根据书名、简介和角色信息，AI 将生成一份包含起承转合结构的完整大纲
        </p>
      </div>

      {/* 工具栏：模板选择 + 知识库 + 输出模式 + 操作按钮 */}
      <div style={styles.toolbar}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", flex: 1 }}>
          <PromptTemplateSelector
            templates={allTemplates}
            selectedId={selectedTemplateId}
            onSelect={setSelectedTemplateId}
            category="outline"
          />
          <KnowledgeSelector
            knowledge={project.knowledge ?? []}
            selectedIds={selectedKnowledgeIds}
            onToggle={handleKnowledgeToggle}
            onSelectAll={handleKnowledgeSelectAll}
            onClearAll={handleKnowledgeClearAll}
            category="outline"
          />
          <OutputModeToggle
            mode={outputMode}
            onToggle={setOutputMode}
            disabled={isGenerating}
          />
        </div>

        <div style={{ display: "flex", gap: 6, alignItems: "center", flexShrink: 0 }}>
          {/* 停止 / 生成 / 重新生成 */}
          {isStreaming ? (
            <button onClick={handleStop} style={{ ...styles.toolbarBtn, ...styles.stopBtn }}>
              <Square size={13} />
              <span>停止生成</span>
            </button>
          ) : (
            <>
              <button
                onClick={handleGenerate}
                disabled={isGenerating || !apiKey}
                style={{
                  ...styles.toolbarBtn,
                  ...styles.toolbarBtnPrimary,
                  ...(isGenerating || !apiKey ? styles.toolbarBtnDisabled : {}),
                }}
              >
                {isGenerating ? (
                  <>
                    <Loader2 size={13} className="spin" />
                    <span>生成中...</span>
                  </>
                ) : (
                  <>
                    <Sparkles size={13} />
                    <span>AI 生成大纲</span>
                  </>
                )}
              </button>

              {/* 重新生成 */}
              {hasOutline && (
                <button
                  onClick={handleRegenerate}
                  disabled={isGenerating || !apiKey}
                  style={{
                    ...styles.toolbarBtn,
                    ...(isGenerating || !apiKey ? styles.toolbarBtnDisabled : {}),
                  }}
                  title="重新生成大纲（替换当前内容）"
                >
                  <RefreshCw size={13} />
                  <span>重新生成</span>
                </button>
              )}

              {/* 续写 */}
              {hasOutline && (
                <button
                  onClick={handleContinueWriting}
                  disabled={isGenerating || !apiKey}
                  style={{
                    ...styles.toolbarBtn,
                    ...(isGenerating || !apiKey ? styles.toolbarBtnDisabled : {}),
                  }}
                  title="从当前大纲末尾继续扩写"
                >
                  <Play size={13} />
                  <span>续写</span>
                </button>
              )}

              {/* 选中文本工具栏按钮 */}
              {hasOutline && (
                <>
                  <button
                    onPointerDown={captureSelection}
                    onClick={handleToolbarEdit}
                    disabled={isGenerating}
                    style={{
                      ...styles.toolbarBtn,
                      ...(isGenerating ? styles.toolbarBtnDisabled : {}),
                    }}
                    title="选中大纲中的文字后点击此按钮进行 AI 编辑"
                  >
                    <Sparkles size={13} />
                    <span>编辑选中</span>
                  </button>
                  <button
                    onPointerDown={captureSelection}
                    onClick={handleToolbarDelete}
                    disabled={isGenerating}
                    style={{
                      ...styles.toolbarBtn,
                      ...(isGenerating ? styles.toolbarBtnDisabled : {}),
                    }}
                    title="选中大纲中的文字后点击此按钮删除"
                  >
                    <X size={13} />
                    <span>删除选中</span>
                  </button>
                </>
              )}
            </>
          )}

          {/* 字数 */}
          {displayValue && (
            <span style={styles.wordCount}>{displayValue.length} 字</span>
          )}

          {/* AI 历史 */}
          <button
            onClick={() => setShowHistory(!showHistory)}
            style={{
              ...styles.toolbarBtn,
              ...(showHistory ? styles.toolbarBtnActive : {}),
              ...(aiHistory.length === 0 ? styles.toolbarBtnDisabled : {}),
            }}
            disabled={aiHistory.length === 0}
            title="查看 AI 生成历史"
          >
            <BookOpen size={13} />
            {aiHistory.length > 0 && (
              <span style={{ fontSize: 10, color: "#7a7360" }}>{aiHistory.length}</span>
            )}
          </button>
        </div>
      </div>

      {/* 角色摘要 */}
      {project.characters.length > 0 && (
        <div style={styles.characterSummary}>
          <span style={styles.characterLabel}>已创建角色：</span>
          {project.characters.map((c) => (
            <span key={c.id} style={styles.characterTag}>
              {c.name}
              <span style={styles.characterRole}>{c.role}</span>
            </span>
          ))}
        </div>
      )}

      {/* 大纲编辑区 */}
      <div style={styles.editorArea}>
        <textarea
          ref={textareaRef}
          value={displayValue}
          onChange={(e) => {
            if (!isStreaming) {
              onUpdate({ outline: e.target.value });
            }
          }}
          readOnly={isStreaming}
          placeholder="点击上方按钮生成大纲，或在此手动输入..."
          style={{
            ...styles.textarea,
            ...(isStreaming ? styles.textareaStreaming : {}),
          }}
          rows={18}
        />

        {/* 选中文本浮动菜单 */}
        {selection && selectionMenuPos && (
          <div style={{
            position: "fixed",
            left: selectionMenuPos.x,
            top: selectionMenuPos.y,
            zIndex: 100,
            display: "flex",
            gap: 4,
            padding: "6px 8px",
            background: "rgba(13, 13, 11, 0.95)",
            border: "1px solid rgba(197, 164, 93, 0.3)",
            borderRadius: 8,
            boxShadow: "0 4px 16px rgba(0,0,0,0.5)"
          }}>
            <button
              style={{ padding: "4px 10px", background: "rgba(197, 164, 93, 0.15)", border: "1px solid rgba(197, 164, 93, 0.3)", borderRadius: 4, color: "#c5a45d", fontSize: 12, cursor: "pointer" }}
              onClick={() => { setEditMenuOpen(true); setEditMenuPrompt(""); }}
            >
              <Sparkles size={11} style={{ marginRight: 3, verticalAlign: "middle" }} />
              AI 编辑
            </button>
            <button
              style={{ padding: "4px 10px", background: "transparent", border: "1px solid rgba(197, 164, 93, 0.15)", borderRadius: 4, color: "#a09880", fontSize: 12, cursor: "pointer" }}
              onClick={() => {
                const currentOutline = project.outline || "";
                const newOutline = currentOutline.substring(0, selection.start) + currentOutline.substring(selection.end);
                onUpdate({ outline: newOutline });
                setSelection(null);
                setSelectionMenuPos(null);
              }}
            >
              删除
            </button>
          </div>
        )}

        {/* AI 编辑指令输入框 */}
        {editMenuOpen && selection && (
          <div style={{
            position: "fixed",
            left: selectionMenuPos?.x ?? 200,
            top: (selectionMenuPos?.y ?? 200) - 80,
            zIndex: 101,
            padding: 12,
            background: "rgba(13, 13, 11, 0.95)",
            border: "1px solid rgba(197, 164, 93, 0.3)",
            borderRadius: 8,
            boxShadow: "0 4px 16px rgba(0,0,0,0.5)",
            width: 300
          }}>
            <div style={{ fontSize: 12, color: "#a09880", marginBottom: 6 }}>
              选中了 {selection.text.length} 个字
            </div>
            <input
              type="text"
              value={editMenuPrompt}
              onChange={(e) => setEditMenuPrompt(e.target.value)}
              placeholder="输入编辑要求，如：扩展、简化、改写..."
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter" && editMenuPrompt.trim()) {
                  void handleAIEdit(editMenuPrompt);
                }
                if (e.key === "Escape") {
                  setEditMenuOpen(false);
                }
              }}
              style={{
                width: "100%",
                padding: "6px 8px",
                background: "rgba(9, 9, 8, 0.6)",
                border: "1px solid rgba(197, 164, 93, 0.2)",
                borderRadius: 4,
                color: "#ece6d2",
                fontSize: 13,
                outline: "none"
              }}
            />
            <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
              <button
                style={{ padding: "4px 10px", background: "rgba(197, 164, 93, 0.15)", border: "1px solid rgba(197, 164, 93, 0.3)", borderRadius: 4, color: "#c5a45d", fontSize: 12, cursor: "pointer", flex: 1 }}
                disabled={editMenuLoading || !editMenuPrompt.trim()}
                onClick={() => void handleAIEdit(editMenuPrompt)}
              >
                {editMenuLoading ? <Loader2 size={11} className="spin" style={{ marginRight: 3 }} /> : <Sparkles size={11} style={{ marginRight: 3 }} />}
                执行
              </button>
              <button
                style={{ padding: "4px 10px", background: "transparent", border: "1px solid rgba(197, 164, 93, 0.15)", borderRadius: 4, color: "#a09880", fontSize: 12, cursor: "pointer" }}
                onClick={() => setEditMenuOpen(false)}
              >
                取消
              </button>
            </div>
            {/* 快捷指令 */}
            <div style={{ display: "flex", gap: 4, marginTop: 8, flexWrap: "wrap" }}>
              {["扩展详细", "精简压缩", "调整结构", "增加转折", "丰富细节"].map((cmd) => (
                <button
                  key={cmd}
                  style={{ padding: "2px 8px", background: "rgba(197, 164, 93, 0.08)", border: "1px solid rgba(197, 164, 93, 0.15)", borderRadius: 10, color: "#a09880", fontSize: 11, cursor: "pointer" }}
                  onClick={() => { setEditMenuPrompt(cmd); void handleAIEdit(cmd); }}
                >
                  {cmd}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 错误提示 */}
      {error && (
        <div style={styles.error}>
          {error}
        </div>
      )}

      {/* Token 用量 */}
      <TokenDisplay tokens={lastTokens} />

      {/* AI 历史面板 */}
      {showHistory && aiHistory.length > 0 && (
        <div style={styles.historyPanel}>
          <div style={styles.historyHeader}>
            <span style={styles.historyTitle}>AI 生成历史</span>
            <button
              style={styles.historyCloseBtn}
              onClick={() => setShowHistory(false)}
            >
              <X size={14} />
            </button>
          </div>
          {aiHistory.map((record) => (
            <div key={record.id} style={styles.historyItem}>
              <div style={styles.historyItemHeader}>
                <span style={styles.historyItemType}>
                  {record.metadata?.operationType || "AI 生成"}
                </span>
                <span style={styles.historyItemTime}>
                  {new Date(record.timestamp).toLocaleTimeString("zh-CN")}
                </span>
              </div>
              <div style={styles.historyItemContent}>
                {record.generatedContent}
              </div>
              <button
                style={styles.historyRestoreBtn}
                onClick={() => {
                  onUpdate({ outline: record.generatedContent });
                  setShowHistory(false);
                }}
              >
                恢复此版本
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ============================================================
// 内联样式（暗色主题 + 金色点缀）
// ============================================================

const styles: Record<string, React.CSSProperties> = {
  container: {
    display: "flex",
    flexDirection: "column",
    gap: "16px",
    padding: "24px",
    maxWidth: "860px",
    margin: "0 auto",
    height: "100%",
  },
  header: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
  },
  titleRow: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
  },
  title: {
    margin: 0,
    fontSize: "20px",
    fontWeight: 600,
    color: "#f2ead5",
  },
  subtitle: {
    margin: 0,
    fontSize: "13px",
    color: "rgba(236, 230, 210, 0.55)",
    lineHeight: 1.5,
  },
  toolbar: {
    display: "flex",
    gap: 8,
    alignItems: "center",
    flexWrap: "wrap",
  },
  characterSummary: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "8px",
    padding: "10px 14px",
    background: "rgba(197, 164, 93, 0.06)",
    border: "1px solid rgba(197, 164, 93, 0.15)",
    borderRadius: "6px",
    fontSize: "13px",
  },
  characterLabel: {
    color: "rgba(236, 230, 210, 0.6)",
    marginRight: "4px",
  },
  characterTag: {
    display: "inline-flex",
    alignItems: "center",
    gap: "5px",
    padding: "3px 10px",
    background: "rgba(197, 164, 93, 0.12)",
    border: "1px solid rgba(197, 164, 93, 0.22)",
    borderRadius: "4px",
    color: "#f2ead5",
    fontSize: "13px",
  },
  characterRole: {
    fontSize: "11px",
    color: "rgba(197, 164, 93, 0.7)",
  },
  editorArea: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    minHeight: 0,
    position: "relative",
  },
  textarea: {
    flex: 1,
    width: "100%",
    minHeight: "340px",
    padding: "14px 16px",
    background: "rgba(9, 9, 8, 0.76)",
    border: "1px solid rgba(197, 164, 93, 0.28)",
    borderRadius: "6px",
    color: "#f2ead5",
    fontSize: "14px",
    lineHeight: 1.7,
    resize: "vertical",
    fontFamily: "inherit",
    transition: "border-color 0.3s ease, box-shadow 0.3s ease",
  },
  textareaStreaming: {
    borderColor: "rgba(197, 164, 93, 0.6)",
    boxShadow: "0 0 0 2px rgba(197, 164, 93, 0.15), 0 0 12px rgba(197, 164, 93, 0.1)",
    animation: "streamPulse 1.8s ease-in-out infinite",
    cursor: "default",
  },
  toolbarBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: "5px",
    padding: "5px 12px",
    fontSize: "12px",
    fontWeight: 500,
    borderRadius: "6px",
    border: "1px solid rgba(197, 164, 93, 0.2)",
    background: "transparent",
    color: "rgba(236, 230, 210, 0.6)",
    cursor: "pointer",
    transition: "all 160ms ease",
    whiteSpace: "nowrap",
  },
  toolbarBtnPrimary: {
    background: "linear-gradient(135deg, rgba(197, 164, 93, 0.2), rgba(197, 164, 93, 0.08))",
    border: "1px solid rgba(197, 164, 93, 0.45)",
    color: "#f2ead5",
  },
  toolbarBtnActive: {
    background: "rgba(197, 164, 93, 0.1)",
    border: "1px solid rgba(197, 164, 93, 0.3)",
    color: "#c5a45d",
  },
  toolbarBtnDisabled: {
    opacity: 0.4,
    cursor: "not-allowed",
  },
  stopBtn: {
    background: "linear-gradient(135deg, rgba(220, 80, 60, 0.25), rgba(220, 60, 60, 0.1))",
    border: "1px solid rgba(220, 80, 60, 0.5)",
    color: "#e88",
  },
  wordCount: {
    fontSize: "12px",
    color: "rgba(236, 230, 210, 0.4)",
    flexShrink: 0,
  },
  error: {
    padding: "10px 14px",
    background: "rgba(220, 60, 60, 0.12)",
    border: "1px solid rgba(220, 60, 60, 0.3)",
    borderRadius: "6px",
    color: "#e88",
    fontSize: "13px",
  },
  historyPanel: {
    position: "fixed",
    right: 16,
    top: 60,
    width: 320,
    maxHeight: "60vh",
    overflow: "auto",
    background: "rgba(13, 13, 11, 0.95)",
    border: "1px solid rgba(197, 164, 93, 0.25)",
    borderRadius: 10,
    boxShadow: "0 8px 32px rgba(0,0,0,0.5)",
    zIndex: 50,
    padding: 12,
  },
  historyHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  historyTitle: {
    fontSize: 13,
    fontWeight: 600,
    color: "#ece6d2",
  },
  historyCloseBtn: {
    background: "transparent",
    border: "none",
    color: "#7a7360",
    cursor: "pointer",
    padding: 0,
  },
  historyItem: {
    padding: 8,
    marginBottom: 6,
    background: "rgba(197, 164, 93, 0.04)",
    border: "1px solid rgba(197, 164, 93, 0.08)",
    borderRadius: 6,
  },
  historyItemHeader: {
    display: "flex",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  historyItemType: {
    fontSize: 11,
    color: "#c5a45d",
  },
  historyItemTime: {
    fontSize: 10,
    color: "#7a7360",
  },
  historyItemContent: {
    fontSize: 11,
    color: "#a09880",
    lineHeight: 1.4,
    maxHeight: 60,
    overflow: "hidden",
  },
  historyRestoreBtn: {
    marginTop: 4,
    padding: "2px 8px",
    background: "rgba(197, 164, 93, 0.1)",
    border: "1px solid rgba(197, 164, 93, 0.2)",
    borderRadius: 4,
    color: "#c5a45d",
    fontSize: 10,
    cursor: "pointer",
  },
};

// 注入流式脉冲动画 keyframes
if (typeof document !== "undefined" && !document.getElementById("stream-pulse-keyframes")) {
  const style = document.createElement("style");
  style.id = "stream-pulse-keyframes";
  style.textContent = `
    @keyframes streamPulse {
      0%, 100% { border-color: rgba(197, 164, 93, 0.5); box-shadow: 0 0 0 2px rgba(197, 164, 93, 0.1), 0 0 8px rgba(197, 164, 93, 0.05); }
      50% { border-color: rgba(197, 164, 93, 0.8); box-shadow: 0 0 0 3px rgba(197, 164, 93, 0.2), 0 0 16px rgba(197, 164, 93, 0.15); }
    }
  `;
  document.head.appendChild(style);
}
