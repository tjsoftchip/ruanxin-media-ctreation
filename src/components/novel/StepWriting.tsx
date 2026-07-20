// ============================================================
// 步骤 5：全功能写作编辑器（含自动标注支持）
// - 左侧：章节列表 + 章节摘要
// - 中间：正文编辑器 + 顶部工具栏
// - 右侧：语段预览面板（可折叠）
// - AI 写作（流式）+ 批量标注 + 导出到有声书
// ============================================================

import React, { useState, useCallback, useRef, useEffect, useMemo } from "react";
import {
  ArrowLeft,
  Play,
  Square,
  Loader2,
  Wand2,
  BookOpen,
  FileText,
  Sparkles,
  Eye,
  EyeOff,
  Volume2,
  X,
  Download,
  Trash2,
} from "lucide-react";
import type { NovelProject, NovelChapter, NovelSegment, AIHistoryRecord, PromptTemplate } from "../../types/novel";
import { callLLM, callLLMStreaming, buildPrompt, buildKnowledgeContext } from "./aiService";
import { parseNovelSegments, annotateText } from "./SegmentParser";
import {
  WRITING_SYSTEM_PROMPT,
  WRITING_USER_PROMPT,
} from "./novelPrompts";
import { PromptTemplateSelector, KnowledgeSelector, TokenDisplay, OutputModeToggle, DEFAULT_TEMPLATES } from "./SharedComponents";

// ============================================================
// Props
// ============================================================

interface StepWritingProps {
  project: NovelProject;
  onUpdate: (updates: Partial<NovelProject>) => void;
  apiKey: string;
  chapterId: string;
  onBack: () => void;
  onSwitchChapter?: (chapterId: string) => void;
  customPrompts?: PromptTemplate[];
  onSave?: () => void;
  onExportToAudiobook?: () => Promise<void>;
}

// ============================================================
// AI 写作配置面板
// ============================================================

interface WritingConfig {
  targetWordCount: number;
  selectedCharacterIds: string[];
  useOutline: boolean;
}

// ============================================================
// 主组件
// ============================================================

const StepWriting: React.FC<StepWritingProps> = ({
  project,
  onUpdate,
  apiKey,
  chapterId,
  onBack,
  onSwitchChapter,
  customPrompts,
  onSave,
  onExportToAudiobook,
}) => {
  // 合并自定义提示词和默认模板
  const allTemplates = customPrompts && customPrompts.length > 0
    ? (() => {
        const customIds = new Set(customPrompts.map(p => p.id));
        return [...DEFAULT_TEMPLATES.filter(t => !customIds.has(t.id)), ...customPrompts];
      })()
    : DEFAULT_TEMPLATES;

  // ---- 当前章节 ----
  const chapter = useMemo(
    () => project.chapters.find((c) => c.id === chapterId),
    [project.chapters, chapterId]
  );

  // ---- 编辑器状态 ----
  const [editTitle, setEditTitle] = useState(chapter?.title ?? "");
  const [editSummary, setEditSummary] = useState(chapter?.summary ?? "");
  const [selection, setSelection] = useState<{ start: number; end: number; text: string } | null>(null);
  const [selectionMenuPos, setSelectionMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [editMenuOpen, setEditMenuOpen] = useState(false);
  const [editMenuPrompt, setEditMenuPrompt] = useState("");
  const [editMenuLoading, setEditMenuLoading] = useState(false);
  const [editContent, setEditContent] = useState(chapter?.content ?? "");

  // ---- 流式生成状态 ----
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingContent, setStreamingContent] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  // ---- AI 写作面板 ----
  const [showWritingPanel, setShowWritingPanel] = useState(false);
  const [writingConfig, setWritingConfig] = useState<WritingConfig>({
    targetWordCount: 2000,
    selectedCharacterIds: project.characters.map((c) => c.id),
    useOutline: true,
  });

  // ---- 批量标注 ----
  const [isAnnotating, setIsAnnotating] = useState(false);

  // ---- 批量生成 ----
  const [batchGenerating, setBatchGenerating] = useState(false);
  const [batchProgress, setBatchProgress] = useState({ current: 0, total: 0 });
  const batchAbortRef = useRef<AbortController | null>(null);

  // ---- 章节摘要提取 ----
  const [extractingSummary, setExtractingSummary] = useState(false);

  // ---- 导出 ----
  const [isExporting, setIsExporting] = useState(false);

  // ---- 导出状态（实际弹窗由父组件 NovelConsole/App.tsx 处理） ----
  //

  // ---- TXT 导出 ----
  const [showTxtExportModal, setShowTxtExportModal] = useState(false);
  const [txtExportSelected, setTxtExportSelected] = useState<Set<string>>(new Set());

  // ---- 语段预览面板 ----
  const [showSegmentPanel, setShowSegmentPanel] = useState(true);

  // ---- 错误 ----
  const [error, setError] = useState<string | null>(null);

  // ---- 标注格式校验 ----
  const validateAnnotationFormat = useCallback((content: string): string | null => {
    const lines = content.split("\n").filter((l) => l.trim());
    if (lines.length <= 5) return null; // 太短不校验
    const annotated = lines.filter((l) => /^\[.+\]/.test(l.trim())).length;
    const ratio = annotated / lines.length;
    if (ratio < 0.4) {
      return `AI 输出的标注覆盖率仅 ${Math.round(ratio * 100)}%（${annotated}/${lines.length} 行有标注），建议检查格式或使用「批量标注」功能修正。`;
    }
    return null;
  }, []);

  // ---- Shared component state ----
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
  const [selectedEditTemplateId, setSelectedEditTemplateId] = useState<string>("");
  const [selectedKnowledgeIds, setSelectedKnowledgeIds] = useState<Set<string>>(new Set());
  const [outputMode, setOutputMode] = useState<"streaming" | "traditional">("streaming");
  const [lastTokens, setLastTokens] = useState<{ prompt: number; completion: number; total: number } | undefined>();

  // ---- AI 历史 ----
  const [showHistory, setShowHistory] = useState(false);
  const [aiHistory, setAiHistory] = useState<AIHistoryRecord[]>([]);

  // ---- 编辑器引用 ----
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // ---- 同步章节数据到本地状态 ----
  useEffect(() => {
    const ch = project.chapters.find((c) => c.id === chapterId);
    if (ch) {
      setEditTitle(ch.title);
      setEditSummary(ch.summary);
      setEditContent(ch.content);
    }
  }, [chapterId, project.chapters]);

  // ---- 解析当前内容为语段 ----
  const segments = useMemo<NovelSegment[]>(() => {
    const text = isStreaming ? streamingContent : editContent;
    if (!text.trim()) return [];
    return parseNovelSegments(text, project.characters, chapterId);
  }, [editContent, streamingContent, isStreaming, project.characters, chapterId]);

  // ---- 字数统计 ----
  const wordCount = useMemo(() => {
    const text = isStreaming ? streamingContent : editContent;
    return text.replace(/\s/g, "").length;
  }, [editContent, streamingContent, isStreaming]);

  // ---- 保存当前章节（内容变更时同步解析并持久化 segments） ----
  const saveChapter = useCallback(
    (updates: Partial<NovelChapter>) => {
      let computed = { ...updates };
      if ("content" in updates && updates.content !== undefined) {
        computed.segments = parseNovelSegments(updates.content, project.characters, chapterId);
      }
      const updatedChapters = project.chapters.map((c) =>
        c.id === chapterId ? { ...c, ...computed } : c
      );
      onUpdate({ chapters: updatedChapters });
    },
    [project.chapters, chapterId, project.characters, onUpdate]
  );

  // ---- 记录 AI 历史 ----
  const recordHistory = useCallback(
    (prompt: string, content: string, operation: string) => {
      const record: AIHistoryRecord = {
        id: `h-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        chapterId,
        timestamp: Date.now(),
        prompt: prompt.substring(0, 500),
        generatedContent: content.substring(0, 1000),
        modelConfig: { modelName: "LLM", provider: "openai-compatible" },
        metadata: { operationType: operation },
      };
      setAiHistory((prev) => [record, ...prev]);
    },
    [chapterId]
  );

  // ---- 标题编辑完成 ----
  const handleTitleBlur = useCallback(() => {
    if (editTitle !== chapter?.title) {
      saveChapter({ title: editTitle });
    }
  }, [editTitle, chapter?.title, saveChapter]);

  // ---- 摘要编辑完成 ----
  const handleSummaryBlur = useCallback(() => {
    if (editSummary !== chapter?.summary) {
      saveChapter({ summary: editSummary });
    }
  }, [editSummary, chapter?.summary, saveChapter]);

  // ---- 内容编辑 ----
  const handleContentChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const newContent = e.target.value;
      setEditContent(newContent);
    },
    []
  );

  // ---- 内容失焦时自动保存 ----
  const handleContentBlur = useCallback(() => {
    if (!isStreaming && editContent !== chapter?.content) {
      saveChapter({ content: editContent });
    }
  }, [editContent, chapter?.content, isStreaming, saveChapter]);

  // ---- 选中文本处理 ----
  const handleTextSelect = useCallback(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    if (start !== end) {
      const selectedText = editContent.substring(start, end);
      setSelection({ start, end, text: selectedText });
      // 计算浮动菜单位置
      const rect = textarea.getBoundingClientRect();
      const lineHeight = 28;
      const linesBefore = editContent.substring(0, start).split("\n").length;
      const x = Math.min(rect.left + 200, rect.right - 200);
      const y = rect.top + linesBefore * lineHeight - 40;
      setSelectionMenuPos({ x, y });
    } else {
      setSelection(null);
      setSelectionMenuPos(null);
      setEditMenuOpen(false);
    }
  }, [editContent]);

  // ---- AI 编辑选中文本 ----
  const handleAIEdit = useCallback(async (instruction: string) => {
    if (!selection || !selection.text.trim()) return;
    setEditMenuLoading(true);
    try {
      const response = await callLLM(
        [
          {
            role: "system",
            content: "你是一位专业的小说编辑。请根据用户的指令修改以下文本。只输出修改后的文本，不要添加任何解释。"
          },
          {
            role: "user",
            content: `请修改以下文本，要求：${instruction}\n\n原文：\n${selection.text}`
          }
        ],
        { apiKey, temperature: 0.5 }
      );
      if (response.error) throw new Error(response.error);
      const newText = response.content.trim();
      if (newText) {
        const newContent = editContent.substring(0, selection.start) + newText + editContent.substring(selection.end);
        setEditContent(newContent);
        saveChapter({ content: newContent });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI编辑失败");
    } finally {
      setEditMenuLoading(false);
      setEditMenuOpen(false);
      setSelection(null);
      setSelectionMenuPos(null);
    }
  }, [selection, editContent, apiKey, saveChapter]);

  // ---- 切换章节 ----
  const handleSwitchChapter = useCallback(
    (targetId: string) => {
      if (targetId === chapterId) return;
      if (isStreaming) {
        if (!confirm("正在生成中，确定要切换章节吗？")) return;
        abortRef.current?.abort();
        setIsStreaming(false);
        setStreamingContent("");
      }
      // 先保存当前章节
      saveChapter({ content: editContent, title: editTitle, summary: editSummary });
      onSave?.();
      // 通知父组件切换章节
      onSwitchChapter?.(targetId);
    },
    [chapterId, isStreaming, editContent, editTitle, editSummary, saveChapter, onSave, onSwitchChapter]
  );

  // ---- Knowledge toggle handlers ----
  const handleKnowledgeToggle = useCallback((id: string) => {
    setSelectedKnowledgeIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const handleKnowledgeSelectAll = useCallback(() => {
    const items = (project.knowledge ?? []).filter((k) => k.category === "writing");
    setSelectedKnowledgeIds(new Set(items.map((k) => k.id)));
  }, [project.knowledge]);
  const handleKnowledgeClearAll = useCallback(() => {
    setSelectedKnowledgeIds(new Set());
  }, []);

  // Build selected prompt content
  const getSelectedWritingPromptContent = useCallback(() => {
    const tpl = allTemplates.find((t) => t.id === selectedTemplateId && t.category === "writing");
    return tpl?.content ?? WRITING_USER_PROMPT;
  }, [selectedTemplateId, allTemplates]);

  // ---- AI 写作：开始生成 ----
  const handleStartWriting = useCallback(async () => {
    if (!apiKey) {
      setError("请先配置 API Key");
      return;
    }

    setError(null);
    setIsStreaming(true);
    setStreamingContent("");
    setShowWritingPanel(false);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      // 构建变量
      const chapterTitle = editTitle || "未命名章节";
      const summary = editSummary || "（无摘要）";
      const outline = project.outline || "（无大纲）";

      // 格式化选中角色
      const selectedChars = project.characters.filter((c) =>
        writingConfig.selectedCharacterIds.includes(c.id)
      );
      const charactersText =
        selectedChars.length > 0
          ? selectedChars
              .map(
                (c) =>
                  `角色名：${c.name}，性别：${c.gender}，年龄：${c.age}，定位：${c.role}，性格：${c.personality}`
              )
              .join("\n")
          : "（无角色信息）";

      // 上一章结尾
      let previousChapterEnding = "（本章为第一章或无上一章内容）";
      const currentOrder = chapter?.order ?? 0;
      if (currentOrder > 0) {
        const prevChapter = project.chapters.find(
          (c) => c.order === currentOrder - 1
        );
        if (prevChapter?.content) {
          const tail = prevChapter.content.slice(-300);
          previousChapterEnding = `...${tail}`;
        }
      }

      const additionalContext = writingConfig.useOutline
        ? `请严格参考大纲中的章节规划来创作本章内容。`
        : `请自由发挥创作本章内容。`;

      // 注入知识库
      const knowledgeContext = selectedKnowledgeIds.size > 0
        ? buildKnowledgeContext((project.knowledge ?? []).filter((k) => selectedKnowledgeIds.has(k.id)))
        : buildKnowledgeContext(project.knowledge ?? []);

      const userPrompt = buildPrompt(getSelectedWritingPromptContent(), {
        chapterTitle,
        summary,
        outline,
        characters: charactersText,
        previousChapterEnding,
        additionalContext: additionalContext + knowledgeContext,
        wordCount: String(writingConfig.targetWordCount),
      });

      // 流式调用
      await callLLMStreaming(
        [
          { role: "system", content: WRITING_SYSTEM_PROMPT },
          { role: "user", content: userPrompt },
        ],
        (response) => {
          if (response.error) {
            setError(response.error);
            setIsStreaming(false);
            return;
          }
          setStreamingContent(response.content);
          if (response.isComplete) {
            setIsStreaming(false);
            // 写入章节
            setEditContent(response.content);
            saveChapter({ content: response.content });
            recordHistory(userPrompt, response.content, "AI 写作");
            // 格式校验
            const annotationWarn = validateAnnotationFormat(response.content);
            if (annotationWarn) setError(annotationWarn);
          }
        },
        { apiKey, temperature: 0.8 }
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : "AI 写作失败");
      }
      setIsStreaming(false);
    }
  }, [
    apiKey,
    editTitle,
    editSummary,
    project.outline,
    project.characters,
    project.chapters,
    chapter,
    writingConfig,
    saveChapter,
    getSelectedWritingPromptContent,
  ]);

  // ---- 停止生成 ----
  const handleStopWriting = useCallback(() => {
    abortRef.current?.abort();
    setIsStreaming(false);
    // 保留已生成的内容
    if (streamingContent) {
      setEditContent(streamingContent);
      saveChapter({ content: streamingContent });
    }
  }, [streamingContent, saveChapter]);

  // ---- 续写（从当前内容末尾继续） ----
  const handleContinueWriting = useCallback(async () => {
    if (isStreaming || !editContent.trim()) return;
    setIsStreaming(true);
    setError(null);
    setStreamingContent(editContent);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const continuePrompt = `请继续创作以下小说内容，从最后一段自然衔接，不要重复已有内容，继续推进情节，朝本章结尾方向发展。目标再写 ${writingConfig.targetWordCount} 字左右。

## 章节信息
章节标题：${editTitle}
章节摘要/情节走向：${editSummary || "（无摘要）"}

## 已有内容（请从末尾继续）
${editContent.slice(-1500)}

## 要求
1. 严格按照格式规范，每个语段独立成行，旁白以 [旁白] 开头，对话以 [角色名] 开头
2. 参考章节摘要，推动情节朝摘要描述的方向发展
3. 注意本章的节奏和收束，为章节结尾做铺垫`;

      await callLLMStreaming(
        [
          { role: "system", content: WRITING_SYSTEM_PROMPT },
          { role: "user", content: continuePrompt },
        ],
        (response) => {
          if (response.error) {
            setError(response.error);
            setIsStreaming(false);
            return;
          }
          // 续写：拼接已有内容 + 新生成内容
          const newPart = response.content;
          setStreamingContent(editContent + "\n\n" + newPart);
          if (response.isComplete) {
            setIsStreaming(false);
            const fullContent = editContent + "\n\n" + newPart;
            setEditContent(fullContent);
            saveChapter({ content: fullContent });
            recordHistory(continuePrompt, fullContent, "AI 续写");
            // 格式校验
            const annotationWarn = validateAnnotationFormat(fullContent);
            if (annotationWarn) setError(annotationWarn);
          }
        },
        { apiKey, temperature: 0.8 }
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : "AI 续写失败");
      }
      setIsStreaming(false);
    }
  }, [editContent, editTitle, editSummary, isStreaming, writingConfig.targetWordCount, apiKey, saveChapter, recordHistory]);

  // ---- 批量生成 ----
  const handleBatchGenerate = useCallback(async (count: number) => {
    // 找到当前章节之后的章节
    const sorted = [...project.chapters].sort((a, b) => a.order - b.order);
    const currentIdx = sorted.findIndex((c) => c.id === chapterId);
    if (currentIdx === -1) return;

    const chaptersToGenerate = sorted.slice(currentIdx, currentIdx + count);
    if (chaptersToGenerate.length === 0) {
      setError("没有更多章节需要生成");
      return;
    }

    setBatchGenerating(true);
    setBatchProgress({ current: 0, total: chaptersToGenerate.length });
    const controller = new AbortController();
    batchAbortRef.current = controller;

    // 用本地累积副本，避免闭包中 project.chapters 不更新导致覆盖
    let accumulatedChapters = [...project.chapters];

    try {
      for (let i = 0; i < chaptersToGenerate.length; i++) {
        if (controller.signal.aborted) break;

        const ch = chaptersToGenerate[i];
        setBatchProgress({ current: i + 1, total: chaptersToGenerate.length });

        // 构建上下文：用累积的章节数据获取上一章内容
        const prevChapter = i > 0 ? chaptersToGenerate[i - 1] : sorted[currentIdx - 1];
        const charactersText = project.characters
          .filter((c) => writingConfig.selectedCharacterIds.includes(c.id))
          .map((c) => `${c.name}（${c.role}，${c.personality}）`)
          .join("\n");

        // 从累积数据中获取上一章最新内容（可能已在前几轮生成）
        const prevChapterAccumulated = prevChapter
          ? accumulatedChapters.find((c) => c.id === prevChapter.id) ?? prevChapter
          : undefined;

        const userPrompt = buildPrompt(WRITING_USER_PROMPT, {
          chapterTitle: ch.title,
          summary: ch.summary || "（无摘要）",
          outline: project.outline || "（无大纲）",
          characters: charactersText || "（无角色信息）",
          previousChapterEnding: prevChapterAccumulated?.content ? `...${prevChapterAccumulated.content.slice(-300)}` : "（无上文）",
          additionalContext: "",
          wordCount: String(writingConfig.targetWordCount),
        });

        const messages = [
          { role: "system" as const, content: WRITING_SYSTEM_PROMPT },
          { role: "user" as const, content: userPrompt },
        ];

        const result = await callLLM(messages, { apiKey, temperature: 0.8 });
        if (result.tokens) setLastTokens(result.tokens);
        if (result.error) {
          setError(`第${i + 1}章生成失败: ${result.error}`);
          break;
        }

        // 更新累积副本
        accumulatedChapters = accumulatedChapters.map((c) =>
          c.id === ch.id ? { ...c, content: result.content } : c
        );
        onUpdate({ chapters: accumulatedChapters });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "批量生成失败");
    } finally {
      setBatchGenerating(false);
      batchAbortRef.current = null;
    }
  }, [project.chapters, project.characters, project.outline, chapterId, writingConfig, apiKey, onUpdate]);

  // ---- 停止批量生成 ----
  const handleStopBatch = useCallback(() => {
    batchAbortRef.current?.abort();
    setBatchGenerating(false);
  }, []);

  // ---- 提取章节摘要 ----
  const handleExtractSummary = useCallback(async () => {
    const contentToSummarize = isStreaming ? streamingContent : editContent;
    if (!contentToSummarize.trim()) {
      setError("没有内容可提取摘要");
      return;
    }
    setExtractingSummary(true);
    try {
      const result = await callLLM(
        [
          {
            role: "system",
            content: "你是一位专业的小说编辑。请为以下章节内容提取一份简洁的摘要（100-200字），概括主要事件、角色行动和情节推进。只输出摘要内容。"
          },
          {
            role: "user",
            content: `章节标题：${editTitle}\n\n内容：\n${contentToSummarize}`
          }
        ],
        { apiKey, temperature: 0.3 }
      );
      if (result.error) throw new Error(result.error);
      const summary = result.content.trim();
      if (summary) {
        setEditSummary(summary);
        saveChapter({ contentSummary: summary });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "摘要提取失败");
    } finally {
      setExtractingSummary(false);
    }
  }, [editContent, streamingContent, isStreaming, editTitle, apiKey, saveChapter]);

  // ---- 批量标注 ----
  const handleBatchAnnotate = useCallback(async () => {
    const textToAnnotate = isStreaming ? streamingContent : editContent;
    if (!textToAnnotate.trim()) {
      setError("没有可标注的内容");
      return;
    }
    if (!apiKey) {
      setError("请先配置 API Key");
      return;
    }

    // 检查是否已经有标注格式
    const hasAnnotations = /^\[.+\]/m.test(textToAnnotate);
    if (hasAnnotations) {
      if (!confirm("当前内容似乎已有标注，是否仍要重新标注？")) return;
    }

    setIsAnnotating(true);
    setError(null);

    try {
      // 查找自定义标注提示词
      const annotationPrompt = customPrompts?.find(p => p.category === "audiobook-annotation");
      const annotated = await annotateText(
        textToAnnotate,
        project.characters,
        apiKey,
        annotationPrompt?.content
      );
      setEditContent(annotated);
      saveChapter({ content: annotated });
    } catch (err) {
      setError(err instanceof Error ? err.message : "标注失败");
    } finally {
      setIsAnnotating(false);
    }
  }, [editContent, streamingContent, isStreaming, apiKey, project.characters, saveChapter]);

  // ---- 导出到有声书（委托给父组件，统一通过 NovelConsole 处理） ----
  const handleExportToAudiobook = useCallback(async () => {
    const hasAnyContent = project.chapters.some(c => c.content?.trim());
    if (!hasAnyContent) {
      setError("没有可导出的内容");
      return;
    }
    setIsExporting(true);
    setError(null);
    try {
      // 先保存当前内容
      saveChapter({ content: editContent });
      onSave?.();
      // 委托给父组件的导出处理（统一弹窗逻辑在 App.tsx）
      if (onExportToAudiobook) {
        await onExportToAudiobook();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "导出失败");
    } finally {
      setIsExporting(false);
    }
  }, [editContent, project.id, project.chapters, saveChapter, onSave, onExportToAudiobook]);

  // ---- TXT 导出：打开弹窗 ----
  const handleOpenTxtExport = useCallback(() => {
    // 默认选中有内容的章节
    const defaultSelected = new Set(
      project.chapters.filter((c) => c.content?.trim()).map((c) => c.id)
    );
    setTxtExportSelected(defaultSelected);
    setShowTxtExportModal(true);
  }, [project.chapters]);

  // ---- TXT 导出：切换选中 ----
  const toggleTxtExportChapter = useCallback((id: string) => {
    setTxtExportSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // ---- TXT 导出：全选/取消全选 ----
  const toggleTxtExportAll = useCallback(() => {
    const allIds = project.chapters.map((c) => c.id);
    const allSelected = allIds.every((id) => txtExportSelected.has(id));
    setTxtExportSelected(allSelected ? new Set() : new Set(allIds));
  }, [project.chapters, txtExportSelected]);

  // ---- TXT 导出：执行导出 ----
  const handleTxtExport = useCallback(() => {
    const sorted = [...project.chapters]
      .filter((c) => txtExportSelected.has(c.id))
      .sort((a, b) => a.order - b.order);

    if (sorted.length === 0) {
      setError("请至少选择一个章节");
      return;
    }

    const parts: string[] = [];
    for (const ch of sorted) {
      const title = ch.title || "未命名章节";
      const content = ch.content?.trim() || "（暂无内容）";
      parts.push(`${title}\n${"=".repeat(16)}\n\n${content}`);
    }

    const txt = parts.join("\n\n\n");
    const blob = new Blob([txt], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${project.title || "小说"}_导出.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    setShowTxtExportModal(false);
  }, [project.chapters, project.title, txtExportSelected]);

  // ---- 清空当前章节内容 ----
  const handleClearContent = useCallback(() => {
    if (!editContent.trim()) {
      setError("当前章节没有内容可清空");
      return;
    }
    if (!confirm("确定要清空当前章节的内容吗？此操作不可撤销。")) return;
    setEditContent("");
    saveChapter({ content: "" });
  }, [editContent, saveChapter]);

  // ---- 渲染 ----
  if (!chapter) {
    return (
      <div style={styles.notFound}>
        <FileText size={48} strokeWidth={1} style={{ color: "rgba(197,164,93,0.3)" }} />
        <span style={{ color: "rgba(197,164,93,0.5)", fontSize: 14 }}>
          未找到章节（ID: {chapterId}）
        </span>
        <button onClick={onBack} style={styles.backBtnSmall}>
          <ArrowLeft size={14} /> 返回章节列表
        </button>
      </div>
    );
  }

  const displayContent = isStreaming ? streamingContent : editContent;

  return (
    <div style={styles.container}>
      {/* ============ 左侧边栏 ============ */}
      <div style={styles.sidebar}>
        {/* 章节列表 */}
        <div style={styles.sidebarSection}>
          <div style={styles.sidebarSectionTitle}>
            <BookOpen size={13} style={{ color: "#c5a45d" }} />
            <span>章节列表</span>
          </div>
          <div style={styles.chapterList}>
            {[...project.chapters]
              .sort((a, b) => a.order - b.order)
              .map((ch) => (
                <button
                  key={ch.id}
                  onClick={() => handleSwitchChapter(ch.id)}
                  style={{
                    ...styles.chapterItem,
                    ...(ch.id === chapterId ? styles.chapterItemActive : {}),
                  }}
                >
                  <span style={styles.chapterOrder}>{ch.order + 1}</span>
                  <span style={styles.chapterItemTitle} title={ch.title}>
                    {ch.title || "未命名"}
                  </span>
                  {ch.content && (
                    <span style={styles.chapterWordBadge}>
                      {ch.content.replace(/\s/g, "").length}
                    </span>
                  )}
                </button>
              ))}
          </div>
        </div>

        {/* 当前章节摘要 */}
        <div style={styles.sidebarSection}>
          <div style={styles.sidebarSectionTitle}>
            <FileText size={13} style={{ color: "#c5a45d" }} />
            <span>章节摘要</span>
          </div>
          <textarea
            value={editSummary}
            onChange={(e) => setEditSummary(e.target.value)}
            onBlur={handleSummaryBlur}
            placeholder="输入本章摘要 / 情节走向..."
            style={styles.summaryTextarea}
            rows={6}
          />
        </div>
      </div>

      {/* ============ 主编辑区 ============ */}
      <div style={styles.mainArea}>
        {/* 顶部工具栏 */}
        <div style={styles.toolbar}>
          {/* 左侧：返回 + 标题 */}
          <div style={styles.toolbarLeft}>
            <button onClick={onBack} style={styles.toolbarBackBtn} title="返回章节列表">
              <ArrowLeft size={15} />
            </button>
            <input
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              onBlur={handleTitleBlur}
              placeholder="章节标题"
              style={styles.titleInput}
            />
            <span style={styles.wordCountBadge}>{wordCount} 字</span>
            <TokenDisplay tokens={lastTokens} />
          </div>

          {/* 右侧：操作按钮 */}
          <div style={styles.toolbarRight}>
            {/* AI 写作按钮 */}
            <button
              onClick={() => setShowWritingPanel(!showWritingPanel)}
              disabled={isStreaming}
              style={{
                ...styles.toolbarBtn,
                ...(showWritingPanel ? styles.toolbarBtnActive : {}),
                ...(isStreaming ? styles.toolbarBtnDisabled : {}),
              }}
              title="AI 写作配置"
            >
              <Wand2 size={13} />
              <span>AI 写作</span>
            </button>

            {/* 续写按钮 */}
            {editContent.trim() && (
              <button
                onClick={() => void handleContinueWriting()}
                disabled={isStreaming}
                style={{
                  ...styles.toolbarBtn,
                  ...(isStreaming ? styles.toolbarBtnDisabled : {}),
                }}
                title="从当前内容末尾继续创作"
              >
                {isStreaming ? (
                  <Loader2 size={13} style={{ animation: "spin 1s linear infinite" }} />
                ) : (
                  <Play size={13} />
                )}
                <span>续写</span>
              </button>
            )}

            {/* 批量标注按钮 */}
            <button
              onClick={handleBatchAnnotate}
              disabled={isStreaming || isAnnotating}
              style={{
                ...styles.toolbarBtn,
                ...(isStreaming || isAnnotating ? styles.toolbarBtnDisabled : {}),
              }}
              title="批量添加情感标注"
            >
              {isAnnotating ? (
                <Loader2 size={13} style={{ animation: "spin 1s linear infinite" }} />
              ) : (
                <Sparkles size={13} />
              )}
              <span>{isAnnotating ? "标注中..." : "批量标注"}</span>
            </button>

            {/* 摘要提取按钮 */}
            <button
              onClick={handleExtractSummary}
              disabled={isStreaming || extractingSummary || !editContent.trim()}
              style={{
                ...styles.toolbarBtn,
                ...(isStreaming || extractingSummary ? styles.toolbarBtnDisabled : {}),
              }}
              title="AI 提取章节摘要"
            >
              {extractingSummary ? (
                <Loader2 size={13} style={{ animation: "spin 1s linear infinite" }} />
              ) : (
                <FileText size={13} />
              )}
              <span>{extractingSummary ? "提取中..." : "提取摘要"}</span>
            </button>

            {/* 批量生成按钮 */}
            {!batchGenerating ? (
              <div style={{ position: "relative" }}>
                <button
                  onClick={() => handleBatchGenerate(5)}
                  disabled={isStreaming}
                  style={{
                    ...styles.toolbarBtn,
                    ...(isStreaming ? styles.toolbarBtnDisabled : {}),
                  }}
                  title="批量生成后续5章"
                >
                  <Play size={13} />
                  <span>批量生成</span>
                </button>
              </div>
            ) : (
              <button
                onClick={handleStopBatch}
                style={{ ...styles.toolbarBtn, background: "rgba(220, 50, 50, 0.15)", color: "#ff6b6b" }}
                title="停止批量生成"
              >
                <Square size={13} />
                <span>停止 ({batchProgress.current}/{batchProgress.total})</span>
              </button>
            )}

            {/* 导出按钮 */}
            <button
              onClick={handleExportToAudiobook}
              disabled={isStreaming || isExporting}
              style={{
                ...styles.toolbarBtnPrimary,
                ...(isStreaming || isExporting ? styles.toolbarBtnDisabled : {}),
              }}
              title="导出到有声书工作区"
            >
              {isExporting ? (
                <Loader2 size={13} style={{ animation: "spin 1s linear infinite" }} />
              ) : (
                <Volume2 size={13} />
              )}
              <span>{isExporting ? "导出中..." : "导出到有声书"}</span>
            </button>

            {/* 导出 TXT 按钮 */}
            <button
              onClick={handleOpenTxtExport}
              disabled={isStreaming}
              style={{
                ...styles.toolbarBtn,
                ...(isStreaming ? styles.toolbarBtnDisabled : {}),
              }}
              title="导出为 TXT 文件"
            >
              <Download size={13} />
              <span>导出TXT</span>
            </button>

            {/* 清空内容按钮 */}
            <button
              onClick={handleClearContent}
              disabled={isStreaming || !editContent.trim()}
              style={{
                ...styles.toolbarBtn,
                ...(isStreaming || !editContent.trim() ? styles.toolbarBtnDisabled : {}),
              }}
              title="清空当前章节内容"
            >
              <Trash2 size={13} />
              <span>清空内容</span>
            </button>

            {/* 语段预览开关 */}
            <button
              onClick={() => setShowSegmentPanel(!showSegmentPanel)}
              style={{
                ...styles.toolbarBtn,
                ...(showSegmentPanel ? styles.toolbarBtnActive : {}),
              }}
              title={showSegmentPanel ? "隐藏语段预览" : "显示语段预览"}
            >
              {showSegmentPanel ? <EyeOff size={13} /> : <Eye size={13} />}
            </button>

            {/* AI 历史按钮 */}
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

        {/* AI 写作配置面板 */}
        {showWritingPanel && (
          <div style={styles.writingPanel}>
            <div style={styles.writingPanelRow}>
              <label style={styles.writingLabel}>
                目标字数
                <input
                  type="number"
                  value={writingConfig.targetWordCount}
                  onChange={(e) =>
                    setWritingConfig((prev) => ({
                      ...prev,
                      targetWordCount: Math.max(100, Number(e.target.value) || 2000),
                    }))
                  }
                  style={styles.writingNumberInput}
                  min={100}
                  step={500}
                />
              </label>

              <label style={styles.writingLabel}>
                <input
                  type="checkbox"
                  checked={writingConfig.useOutline}
                  onChange={(e) =>
                    setWritingConfig((prev) => ({
                      ...prev,
                      useOutline: e.target.checked,
                    }))
                  }
                  style={styles.writingCheckbox}
                />
                参考大纲
              </label>
            </div>

            {/* 角色选择 */}
            {project.characters.length > 0 && (
              <div style={styles.writingPanelRow}>
                <span style={styles.writingLabel}>出场角色：</span>
                <div style={styles.characterCheckboxes}>
                  {project.characters.map((c) => (
                    <label key={c.id} style={styles.characterCheckLabel}>
                      <input
                        type="checkbox"
                        checked={writingConfig.selectedCharacterIds.includes(c.id)}
                        onChange={(e) => {
                          setWritingConfig((prev) => ({
                            ...prev,
                            selectedCharacterIds: e.target.checked
                              ? [...prev.selectedCharacterIds, c.id]
                              : prev.selectedCharacterIds.filter((id) => id !== c.id),
                          }));
                        }}
                        style={styles.writingCheckbox}
                      />
                      <span style={styles.characterCheckName}>{c.name}</span>
                      <span style={styles.characterCheckRole}>{c.role}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {/* 模板选择 + 知识库 + 输出模式 */}
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <PromptTemplateSelector
                templates={allTemplates}
                selectedId={selectedTemplateId}
                onSelect={setSelectedTemplateId}
                category="writing"
              />
              <KnowledgeSelector
                knowledge={project.knowledge ?? []}
                selectedIds={selectedKnowledgeIds}
                onToggle={handleKnowledgeToggle}
                onSelectAll={handleKnowledgeSelectAll}
                onClearAll={handleKnowledgeClearAll}
                category="writing"
              />
              <OutputModeToggle
                mode={outputMode}
                onToggle={setOutputMode}
                disabled={isStreaming}
              />
            </div>

            {/* 生成按钮 */}
            <div style={styles.writingPanelActions}>
              <button
                onClick={handleStartWriting}
                disabled={isStreaming}
                style={styles.generateBtn}
              >
                <Play size={14} />
                <span>开始生成</span>
              </button>
            </div>
          </div>
        )}

        {/* 错误提示 */}
        {error && (
          <div style={styles.errorBar}>
            <span>{error}</span>
            <button onClick={() => setError(null)} style={styles.errorDismiss}>
              &times;
            </button>
          </div>
        )}

        {/* 编辑器主体 */}
        <div style={styles.editorWrapper}>
          {/* 流式生成指示器 */}
          {isStreaming && (
            <div style={styles.streamingIndicator}>
              <div style={styles.streamingPulse} />
              <span style={styles.streamingText}>正在生成中...</span>
              <button onClick={handleStopWriting} style={styles.stopBtn}>
                <Square size={12} />
                <span>停止</span>
              </button>
            </div>
          )}

          <textarea
            ref={textareaRef}
            value={displayContent}
            onChange={handleContentChange}
            onBlur={handleContentBlur}
            onMouseUp={handleTextSelect}
            onKeyUp={handleTextSelect}
            readOnly={isStreaming}
            placeholder={
              isStreaming
                ? ""
                : "开始写作...\n\n支持标注格式：\n[旁白] 叙述内容\n[角色名|情感] 对话内容\n\n或点击「AI 写作」自动生成"
            }
            style={{
              ...styles.editorTextarea,
              ...(isStreaming ? styles.editorTextareaStreaming : {}),
            }}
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
                  const newContent = editContent.substring(0, selection.start) + editContent.substring(selection.end);
                  setEditContent(newContent);
                  saveChapter({ content: newContent });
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
                placeholder="输入编辑要求，如：润色、扩展、简化、改写..."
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
                {["润色", "扩展", "简化", "改写对话", "增加情感"].map((cmd) => (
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
      </div>

      {/* ============ 右侧语段预览面板 ============ */}
      {showSegmentPanel && (
        <div style={styles.segmentPanel}>
          <div style={styles.segmentPanelHeader}>
            <span style={styles.segmentPanelTitle}>
              <FileText size={13} style={{ color: "#c5a45d" }} />
              语段预览
            </span>
            <span style={styles.segmentCount}>{segments.length} 段</span>
          </div>

          <div style={styles.segmentList}>
            {segments.length === 0 ? (
              <div style={styles.segmentEmpty}>
                <FileText size={24} strokeWidth={1} style={{ color: "rgba(197,164,93,0.2)" }} />
                <span style={{ color: "rgba(197,164,93,0.3)", fontSize: 12 }}>
                  暂无语段
                </span>
                <span style={{ color: "rgba(197,164,93,0.2)", fontSize: 11 }}>
                  写入带标注的内容后
                  <br />
                  将在此显示解析结果
                </span>
              </div>
            ) : (
              segments.map((seg, idx) => (
                <div key={seg.id} style={styles.segmentItem}>
                  <div style={styles.segmentItemHeader}>
                    <span
                      style={{
                        ...styles.segmentSpeaker,
                        ...(seg.type === "narration"
                          ? styles.segmentSpeakerNarration
                          : styles.segmentSpeakerDialogue),
                      }}
                    >
                      {seg.speaker}
                    </span>
                    {seg.emotion && (
                      <span style={styles.segmentEmotion}>{seg.emotion}</span>
                    )}
                    {seg.style && (
                      <span style={styles.segmentStyleTag}>{seg.style}</span>
                    )}
                    <span style={styles.segmentIndex}>#{idx + 1}</span>
                  </div>
                  <div style={styles.segmentText}>
                    {seg.text.length > 80
                      ? seg.text.slice(0, 80) + "..."
                      : seg.text}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ============ AI 历史面板 ============ */}
      {showHistory && aiHistory.length > 0 && (
        <div style={{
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
        }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: "#ece6d2" }}>AI 生成历史</span>
            <button
              style={{ background: "transparent", border: "none", color: "#7a7360", cursor: "pointer" }}
              onClick={() => setShowHistory(false)}
            >
              <X size={14} />
            </button>
          </div>
          {aiHistory.map((record) => (
            <div key={record.id} style={{
              padding: 8,
              marginBottom: 6,
              background: "rgba(197, 164, 93, 0.04)",
              border: "1px solid rgba(197, 164, 93, 0.08)",
              borderRadius: 6,
            }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                <span style={{ fontSize: 11, color: "#c5a45d" }}>
                  {record.metadata?.operationType || "AI 生成"}
                </span>
                <span style={{ fontSize: 10, color: "#7a7360" }}>
                  {new Date(record.timestamp).toLocaleTimeString("zh-CN")}
                </span>
              </div>
              <div style={{ fontSize: 11, color: "#a09880", lineHeight: 1.4, maxHeight: 60, overflow: "hidden" }}>
                {record.generatedContent}
              </div>
              <button
                style={{
                  marginTop: 4,
                  padding: "2px 8px",
                  background: "rgba(197, 164, 93, 0.1)",
                  border: "1px solid rgba(197, 164, 93, 0.2)",
                  borderRadius: 4,
                  color: "#c5a45d",
                  fontSize: 10,
                  cursor: "pointer",
                }}
                onClick={() => {
                  setEditContent(record.generatedContent);
                  saveChapter({ content: record.generatedContent });
                  setShowHistory(false);
                }}
              >
                恢复此版本
              </button>
            </div>
          ))}
        </div>
      )}

      {/* ============ TXT 导出弹窗 ============ */}
      {showTxtExportModal && (
        <div style={styles.modalOverlay}>
          <div style={styles.modalBox}>
            <div style={styles.modalHeader}>
              <span style={styles.modalTitle}>导出 TXT</span>
              <button
                onClick={() => setShowTxtExportModal(false)}
                style={styles.modalCloseBtn}
              >
                <X size={15} />
              </button>
            </div>

            {/* 全选/取消全选 */}
            <div style={styles.modalSelectAllRow}>
              <button onClick={toggleTxtExportAll} style={styles.modalSelectAllBtn}>
                {project.chapters.every((c) => txtExportSelected.has(c.id))
                  ? "取消全选"
                  : "全选"}
              </button>
              <span style={styles.modalSelectAllHint}>
                已选 {txtExportSelected.size} / {project.chapters.length} 章
              </span>
            </div>

            {/* 章节列表 */}
            <div style={styles.modalChapterList}>
              {[...project.chapters]
                .sort((a, b) => a.order - b.order)
                .map((ch) => {
                  const charCount = (ch.content || "").replace(/\s/g, "").length;
                  return (
                    <label key={ch.id} style={styles.modalChapterItem}>
                      <input
                        type="checkbox"
                        checked={txtExportSelected.has(ch.id)}
                        onChange={() => toggleTxtExportChapter(ch.id)}
                        style={styles.writingCheckbox}
                      />
                      <span style={styles.modalChapterOrder}>{ch.order + 1}</span>
                      <span style={styles.modalChapterTitle}>
                        {ch.title || "未命名章节"}
                      </span>
                      <span style={styles.modalChapterCount}>{charCount} 字</span>
                    </label>
                  );
                })}
            </div>

            {/* 底部按钮 */}
            <div style={styles.modalActions}>
              <button
                onClick={() => setShowTxtExportModal(false)}
                style={styles.modalCancelBtn}
              >
                取消
              </button>
              <button
                onClick={handleTxtExport}
                disabled={txtExportSelected.size === 0}
                style={{
                  ...styles.modalConfirmBtn,
                  ...(txtExportSelected.size === 0 ? styles.toolbarBtnDisabled : {}),
                }}
              >
                <Download size={13} />
                <span>导出</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============ 全局动画样式 ============ */}
      <style>{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes pulse-border {
          0%, 100% { border-color: rgba(197,164,93,0.25); }
          50% { border-color: rgba(197,164,93,0.6); }
        }
        @keyframes pulse-dot {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.5; transform: scale(0.8); }
        }
      `}</style>
    </div>
  );
};

// ============================================================
// 内联样式
// ============================================================

const styles: Record<string, React.CSSProperties> = {
  // ---- 容器 ----
  container: {
    display: "flex",
    height: "100%",
    background: "#080807",
    overflow: "hidden",
  },

  // ---- 未找到章节 ----
  notFound: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    height: "100%",
    gap: 12,
    background: "#080807",
  },
  backBtnSmall: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    padding: "6px 14px",
    fontSize: 12,
    fontWeight: 600,
    borderRadius: 8,
    border: "1px solid rgba(197,164,93,0.25)",
    background: "rgba(197,164,93,0.08)",
    color: "#c5a45d",
    cursor: "pointer",
  },

  // ---- 左侧边栏 ----
  sidebar: {
    width: 200,
    minWidth: 200,
    display: "flex",
    flexDirection: "column",
    gap: 0,
    background: "rgba(197,164,93,0.03)",
    borderRight: "1px solid rgba(197,164,93,0.1)",
    overflow: "hidden",
  },
  sidebarSection: {
    display: "flex",
    flexDirection: "column",
    padding: "12px 10px",
    borderBottom: "1px solid rgba(197,164,93,0.08)",
    overflow: "hidden",
  },
  sidebarSectionTitle: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    fontSize: 11,
    fontWeight: 700,
    color: "rgba(197,164,93,0.6)",
    textTransform: "uppercase" as const,
    letterSpacing: "0.05em",
    marginBottom: 8,
    flexShrink: 0,
  },
  chapterList: {
    display: "flex",
    flexDirection: "column",
    gap: 3,
    overflowY: "auto",
    flex: 1,
  },
  chapterItem: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    padding: "6px 8px",
    borderRadius: 6,
    border: "1px solid transparent",
    background: "transparent",
    color: "rgba(236,230,210,0.6)",
    fontSize: 12,
    cursor: "pointer",
    textAlign: "left" as const,
    transition: "all 0.12s",
    width: "100%",
  },
  chapterItemActive: {
    background: "rgba(197,164,93,0.1)",
    border: "1px solid rgba(197,164,93,0.25)",
    color: "#c5a45d",
  },
  chapterOrder: {
    width: 20,
    height: 20,
    borderRadius: 5,
    background: "rgba(197,164,93,0.08)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: 10,
    fontWeight: 700,
    color: "rgba(197,164,93,0.5)",
    flexShrink: 0,
  },
  chapterItemTitle: {
    flex: 1,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
  },
  chapterWordBadge: {
    fontSize: 9,
    color: "rgba(197,164,93,0.35)",
    flexShrink: 0,
  },
  summaryTextarea: {
    width: "100%",
    background: "rgba(0,0,0,0.25)",
    border: "1px solid rgba(197,164,93,0.1)",
    borderRadius: 6,
    padding: "8px 10px",
    fontSize: 12,
    color: "rgba(236,230,210,0.7)",
    lineHeight: 1.6,
    resize: "vertical" as const,
    outline: "none",
    fontFamily: "inherit",
    minHeight: 80,
  },

  // ---- 主编辑区 ----
  mainArea: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
    minWidth: 0,
  },

  // ---- 工具栏 ----
  toolbar: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "8px 14px",
    borderBottom: "1px solid rgba(197,164,93,0.1)",
    background: "rgba(197,164,93,0.02)",
    flexShrink: 0,
    gap: 10,
  },
  toolbarLeft: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  toolbarRight: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    flexShrink: 0,
  },
  toolbarBackBtn: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: 30,
    height: 30,
    borderRadius: 7,
    border: "1px solid rgba(197,164,93,0.15)",
    background: "transparent",
    color: "rgba(236,230,210,0.5)",
    cursor: "pointer",
    flexShrink: 0,
    transition: "all 0.12s",
  },
  titleInput: {
    background: "transparent",
    border: "none",
    outline: "none",
    fontSize: 15,
    fontWeight: 700,
    color: "#ece6d2",
    padding: "2px 0",
    minWidth: 0,
    flex: 1,
  },
  wordCountBadge: {
    fontSize: 11,
    color: "rgba(197,164,93,0.45)",
    background: "rgba(197,164,93,0.06)",
    padding: "2px 8px",
    borderRadius: 10,
    flexShrink: 0,
    fontWeight: 600,
  },
  toolbarBtn: {
    display: "flex",
    alignItems: "center",
    gap: 5,
    padding: "5px 12px",
    fontSize: 11,
    fontWeight: 600,
    borderRadius: 7,
    border: "1px solid rgba(197,164,93,0.18)",
    background: "transparent",
    color: "rgba(236,230,210,0.6)",
    cursor: "pointer",
    transition: "all 0.12s",
    whiteSpace: "nowrap" as const,
  },
  toolbarBtnActive: {
    background: "rgba(197,164,93,0.1)",
    border: "1px solid rgba(197,164,93,0.3)",
    color: "#c5a45d",
  },
  toolbarBtnPrimary: {
    display: "flex",
    alignItems: "center",
    gap: 5,
    padding: "5px 14px",
    fontSize: 11,
    fontWeight: 700,
    borderRadius: 7,
    border: "none",
    background: "linear-gradient(135deg, #c5a45d 0%, #a8893f 100%)",
    color: "#080807",
    cursor: "pointer",
    transition: "all 0.12s",
    whiteSpace: "nowrap" as const,
  },
  toolbarBtnDisabled: {
    opacity: 0.4,
    cursor: "not-allowed",
  },

  // ---- AI 写作面板 ----
  writingPanel: {
    display: "flex",
    flexDirection: "column",
    gap: 10,
    padding: "12px 14px",
    background: "rgba(197,164,93,0.04)",
    borderBottom: "1px solid rgba(197,164,93,0.12)",
    flexShrink: 0,
  },
  writingPanelRow: {
    display: "flex",
    alignItems: "flex-start",
    gap: 12,
    flexWrap: "wrap" as const,
  },
  writingLabel: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    fontSize: 12,
    color: "rgba(236,230,210,0.6)",
    fontWeight: 600,
  },
  writingNumberInput: {
    width: 80,
    padding: "4px 8px",
    fontSize: 12,
    background: "rgba(0,0,0,0.3)",
    border: "1px solid rgba(197,164,93,0.15)",
    borderRadius: 5,
    color: "#ece6d2",
    outline: "none",
    fontFamily: "inherit",
  },
  writingCheckbox: {
    accentColor: "#c5a45d",
    width: 14,
    height: 14,
    cursor: "pointer",
  },
  characterCheckboxes: {
    display: "flex",
    flexWrap: "wrap" as const,
    gap: 6,
    flex: 1,
  },
  characterCheckLabel: {
    display: "flex",
    alignItems: "center",
    gap: 4,
    padding: "3px 8px",
    borderRadius: 5,
    background: "rgba(197,164,93,0.06)",
    border: "1px solid rgba(197,164,93,0.1)",
    cursor: "pointer",
    fontSize: 11,
  },
  characterCheckName: {
    color: "#ece6d2",
    fontWeight: 600,
    fontSize: 11,
  },
  characterCheckRole: {
    color: "rgba(197,164,93,0.4)",
    fontSize: 10,
  },
  writingPanelActions: {
    display: "flex",
    justifyContent: "flex-end",
    paddingTop: 4,
  },
  generateBtn: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    padding: "7px 18px",
    fontSize: 12,
    fontWeight: 700,
    borderRadius: 7,
    border: "none",
    background: "linear-gradient(135deg, #c5a45d 0%, #a8893f 100%)",
    color: "#080807",
    cursor: "pointer",
    transition: "all 0.12s",
  },

  // ---- 错误栏 ----
  errorBar: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "8px 14px",
    background: "rgba(232,80,80,0.08)",
    borderBottom: "1px solid rgba(232,80,80,0.15)",
    color: "#e8a0a0",
    fontSize: 12,
    flexShrink: 0,
  },
  errorDismiss: {
    background: "transparent",
    border: "none",
    color: "#e8a0a0",
    fontSize: 16,
    cursor: "pointer",
    padding: "0 4px",
    lineHeight: 1,
  },

  // ---- 编辑器主体 ----
  editorWrapper: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
    position: "relative" as const,
  },
  editorTextarea: {
    flex: 1,
    width: "100%",
    padding: "16px 20px",
    background: "rgba(9,9,8,0.6)",
    border: "1px solid rgba(197,164,93,0.15)",
    borderRadius: 0,
    color: "#ece6d2",
    fontSize: 14,
    lineHeight: 2,
    resize: "none" as const,
    outline: "none",
    fontFamily: "'Noto Serif SC', 'Source Han Serif SC', 'SimSun', serif",
    letterSpacing: "0.02em",
    tabSize: 2,
    overflowY: "auto",
  },
  editorTextareaStreaming: {
    borderColor: "rgba(197,164,93,0.45)",
    animation: "pulse-border 2s ease-in-out infinite",
  },

  // ---- 流式指示器 ----
  streamingIndicator: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "6px 14px",
    background: "rgba(197,164,93,0.06)",
    borderBottom: "1px solid rgba(197,164,93,0.12)",
    flexShrink: 0,
  },
  streamingPulse: {
    width: 8,
    height: 8,
    borderRadius: "50%",
    background: "#c5a45d",
    animation: "pulse-dot 1.2s ease-in-out infinite",
  },
  streamingText: {
    fontSize: 12,
    color: "#c5a45d",
    fontWeight: 600,
    flex: 1,
  },
  stopBtn: {
    display: "flex",
    alignItems: "center",
    gap: 5,
    padding: "4px 12px",
    fontSize: 11,
    fontWeight: 600,
    borderRadius: 6,
    border: "1px solid rgba(232,80,80,0.3)",
    background: "rgba(232,80,80,0.08)",
    color: "#e8a0a0",
    cursor: "pointer",
    transition: "all 0.12s",
  },

  // ---- 语段预览面板 ----
  segmentPanel: {
    width: 250,
    minWidth: 250,
    display: "flex",
    flexDirection: "column",
    background: "rgba(197,164,93,0.02)",
    borderLeft: "1px solid rgba(197,164,93,0.1)",
    overflow: "hidden",
  },
  segmentPanelHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "12px 12px 10px",
    borderBottom: "1px solid rgba(197,164,93,0.08)",
    flexShrink: 0,
  },
  segmentPanelTitle: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    fontSize: 11,
    fontWeight: 700,
    color: "rgba(197,164,93,0.6)",
    textTransform: "uppercase" as const,
    letterSpacing: "0.05em",
  },
  segmentCount: {
    fontSize: 10,
    color: "rgba(197,164,93,0.35)",
    fontWeight: 600,
  },
  segmentList: {
    flex: 1,
    overflowY: "auto",
    padding: "8px 10px",
    display: "flex",
    flexDirection: "column",
    gap: 6,
  },
  segmentEmpty: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    height: "100%",
    gap: 8,
    textAlign: "center" as const,
  },
  segmentItem: {
    padding: "8px 10px",
    background: "rgba(197,164,93,0.03)",
    border: "1px solid rgba(197,164,93,0.08)",
    borderRadius: 6,
    display: "flex",
    flexDirection: "column",
    gap: 4,
  },
  segmentItemHeader: {
    display: "flex",
    alignItems: "center",
    gap: 5,
    flexWrap: "wrap" as const,
  },
  segmentSpeaker: {
    fontSize: 11,
    fontWeight: 700,
    padding: "1px 6px",
    borderRadius: 4,
  },
  segmentSpeakerNarration: {
    background: "rgba(100,140,200,0.12)",
    color: "rgba(140,180,230,0.8)",
  },
  segmentSpeakerDialogue: {
    background: "rgba(197,164,93,0.12)",
    color: "#c5a45d",
  },
  segmentEmotion: {
    fontSize: 10,
    fontWeight: 600,
    padding: "1px 5px",
    borderRadius: 3,
    background: "rgba(200,100,100,0.1)",
    color: "rgba(230,140,140,0.7)",
  },
  segmentStyleTag: {
    fontSize: 10,
    fontWeight: 600,
    padding: "1px 5px",
    borderRadius: 3,
    background: "rgba(100,200,140,0.1)",
    color: "rgba(140,230,170,0.6)",
  },
  segmentIndex: {
    fontSize: 9,
    color: "rgba(197,164,93,0.25)",
    marginLeft: "auto",
  },
  segmentText: {
    fontSize: 11,
    color: "rgba(236,230,210,0.5)",
    lineHeight: 1.5,
    overflow: "hidden",
    display: "-webkit-box",
    WebkitLineClamp: 2,
    WebkitBoxOrient: "vertical" as const,
  },

  // ---- TXT 导出弹窗 ----
  modalOverlay: {
    position: "fixed" as const,
    inset: 0,
    zIndex: 200,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "rgba(0,0,0,0.6)",
    backdropFilter: "blur(4px)",
  },
  modalBox: {
    display: "flex",
    flexDirection: "column" as const,
    width: 420,
    maxHeight: "70vh",
    background: "rgba(13, 13, 11, 0.97)",
    border: "1px solid rgba(197, 164, 93, 0.25)",
    borderRadius: 12,
    boxShadow: "0 12px 48px rgba(0,0,0,0.6)",
    overflow: "hidden",
  },
  modalHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "14px 16px 12px",
    borderBottom: "1px solid rgba(197, 164, 93, 0.12)",
    flexShrink: 0,
  },
  modalTitle: {
    fontSize: 14,
    fontWeight: 700,
    color: "#ece6d2",
  },
  modalCloseBtn: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: 26,
    height: 26,
    borderRadius: 6,
    border: "none",
    background: "transparent",
    color: "#7a7360",
    cursor: "pointer",
  },
  modalSelectAllRow: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "10px 16px",
    borderBottom: "1px solid rgba(197, 164, 93, 0.08)",
    flexShrink: 0,
  },
  modalSelectAllBtn: {
    padding: "4px 12px",
    fontSize: 11,
    fontWeight: 600,
    borderRadius: 6,
    border: "1px solid rgba(197, 164, 93, 0.2)",
    background: "rgba(197, 164, 93, 0.08)",
    color: "#c5a45d",
    cursor: "pointer",
  },
  modalSelectAllHint: {
    fontSize: 11,
    color: "rgba(197, 164, 93, 0.45)",
  },
  modalChapterList: {
    flex: 1,
    overflowY: "auto" as const,
    padding: "8px 16px",
    display: "flex",
    flexDirection: "column" as const,
    gap: 4,
  },
  modalChapterItem: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "7px 10px",
    borderRadius: 6,
    border: "1px solid rgba(197, 164, 93, 0.08)",
    background: "rgba(197, 164, 93, 0.03)",
    cursor: "pointer",
    transition: "all 0.12s",
  },
  modalChapterOrder: {
    width: 20,
    height: 20,
    borderRadius: 5,
    background: "rgba(197,164,93,0.08)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: 10,
    fontWeight: 700,
    color: "rgba(197,164,93,0.5)",
    flexShrink: 0,
  },
  modalChapterTitle: {
    flex: 1,
    fontSize: 12,
    color: "rgba(236,230,210,0.7)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
  },
  modalChapterCount: {
    fontSize: 10,
    color: "rgba(197,164,93,0.35)",
    flexShrink: 0,
  },
  modalActions: {
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 8,
    padding: "12px 16px",
    borderTop: "1px solid rgba(197, 164, 93, 0.12)",
    flexShrink: 0,
  },
  modalCancelBtn: {
    padding: "6px 16px",
    fontSize: 12,
    fontWeight: 600,
    borderRadius: 7,
    border: "1px solid rgba(197, 164, 93, 0.18)",
    background: "transparent",
    color: "rgba(236,230,210,0.6)",
    cursor: "pointer",
  },
  modalConfirmBtn: {
    display: "flex",
    alignItems: "center",
    gap: 5,
    padding: "6px 18px",
    fontSize: 12,
    fontWeight: 700,
    borderRadius: 7,
    border: "none",
    background: "linear-gradient(135deg, #c5a45d 0%, #a8893f 100%)",
    color: "#080807",
    cursor: "pointer",
  },
};

export default StepWriting;
