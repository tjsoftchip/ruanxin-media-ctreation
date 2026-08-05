// ============================================================
// NovelConsole — 小说创作主控制台
// 管理步骤导航 (0-7)、小说项目数据、导出有声书/漫剧
// ============================================================

import { useState, useCallback, useMemo, useEffect, useRef } from "react";
import {
  BookOpen,
  Sparkles,
  Globe,
  Users,
  FileText,
  List,
  PenLine,
  Volume2,
  Save,
  Check,
  Loader2,
  Database,
  Plus,
  Trash2,
  ChevronDown,
  ChevronRight,
  Upload,
  Image as ImageIcon,
  Film,
} from "lucide-react";
import type { StoredNovelWorkspace, NovelProject, KnowledgeItem, PromptTemplate } from "../../types/novel";
import StepInspiration from "./StepInspiration";
import StepWorldBuilding from "./StepWorldBuilding";
import StepCharacters from "./StepCharacters";
import StepOutline from "./StepOutline";
import StepChapters from "./StepChapters";
import StepWriting from "./StepWriting";
import StepCharacterDesign from "./StepCharacterDesign";
import StepStoryboardPreplan from "./StepStoryboardPreplan";

// ==================== Types ====================

interface NovelConsoleProps {
  workspace: StoredNovelWorkspace;
  apiKey: string;
  apiEndpoint: string;
  customPrompts?: PromptTemplate[];
  onPatch: (updates: Partial<StoredNovelWorkspace>) => void;
  onSave: () => void;
  onExportToAudiobook: () => Promise<void>;
  onExportToVideobook?: () => Promise<void>;
}

interface StepDef {
  key: number;
  label: string;
  icon: React.ReactNode;
  checkComplete: (project: NovelProject) => boolean;
}

// ==================== Step Definitions ====================

const STEPS: StepDef[] = [
  {
    key: 0,
    label: "灵感构思",
    icon: <Sparkles size={16} />,
    checkComplete: (p) => !!(p.inspiration || p.title),
  },
  {
    key: 1,
    label: "世界观构建",
    icon: <Globe size={16} />,
    checkComplete: (p) =>
      !!(p.worldView || (p.locations && p.locations.length > 0) || (p.factions && p.factions.length > 0)),
  },
  {
    key: 2,
    label: "角色创建",
    icon: <Users size={16} />,
    checkComplete: (p) => p.characters.length > 0,
  },
  {
    key: 3,
    label: "角色定妆",
    icon: <ImageIcon size={16} />,
    checkComplete: (p) => p.characters.some((c) => c.costumes && c.costumes.length > 0),
  },
  {
    key: 4,
    label: "大纲生成",
    icon: <FileText size={16} />,
    checkComplete: (p) => !!p.outline,
  },
  {
    key: 5,
    label: "分镜预规划",
    icon: <Film size={16} />,
    checkComplete: (p) => (p.storyboards?.length ?? 0) > 0 && p.storyboards!.some((s) => s.scenes.length > 0),
  },
  {
    key: 6,
    label: "章节大纲",
    icon: <List size={16} />,
    checkComplete: (p) => p.chapters.length > 0,
  },
];

// ==================== Helpers ====================

function countWords(text: string): number {
  if (!text) return 0;
  // Count Chinese chars individually + English word groups
  const chinese = (text.match(/[一-鿿]/g) || []).length;
  const english = (text.replace(/[一-鿿]/g, "").match(/[a-zA-Z]+/g) || []).length;
  return chinese + english;
}

// ==================== Component ====================

export default function NovelConsole({
  workspace,
  apiKey,
  apiEndpoint,
  customPrompts,
  onPatch,
  onSave,
  onExportToAudiobook,
  onExportToVideobook,
}: NovelConsoleProps) {
  const [currentStep, setCurrentStep] = useState(0);
  const [writingChapterId, setWritingChapterId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState(workspace.novelProject.title ?? "");
  const [saving, setSaving] = useState(false);
  const [showKnowledge, setShowKnowledge] = useState(false);
  const [newKnowledgeName, setNewKnowledgeName] = useState("");
  const [newKnowledgeContent, setNewKnowledgeContent] = useState("");

  const project = workspace.novelProject;
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSavedRef = useRef<string>("");

  // Sync title from project
  useEffect(() => {
    setEditTitle(project.title ?? "");
  }, [project.title]);

  // ---- NovelProject partial update ----
  const handleNovelUpdate = useCallback(
    (updates: Partial<NovelProject>) => {
      const current = workspace.novelProject;
      const merged: NovelProject = {
        ...current,
        ...updates,
        updatedAt: new Date().toISOString(),
      };
      onPatch({ novelProject: merged });
    },
    [workspace.novelProject, onPatch]
  );

  // ---- Auto-save debounce ----
  useEffect(() => {
    const serialized = JSON.stringify(workspace.novelProject);
    if (serialized === lastSavedRef.current) return;

    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    autoSaveTimer.current = setTimeout(() => {
      lastSavedRef.current = serialized;
      onSave();
    }, 30000);

    return () => {
      if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    };
  }, [workspace.novelProject, onSave]);

  // ---- Manual save ----
  const handleSave = useCallback(async () => {
    setSaving(true);
    try {
      lastSavedRef.current = JSON.stringify(workspace.novelProject);
      await onSave();
      // Brief visual feedback
      setTimeout(() => setSaving(false), 600);
    } catch {
      setSaving(false);
    }
  }, [workspace.novelProject, onSave]);

  // ---- Title edit ----
  const handleTitleBlur = useCallback(() => {
    const trimmed = editTitle.trim();
    if (trimmed !== project.title) {
      handleNovelUpdate({ title: trimmed });
    }
  }, [editTitle, project.title, handleNovelUpdate]);

  // ---- Enter writing step ----
  const handleEnterWriting = useCallback(
    (chapterId: string) => {
      setWritingChapterId(chapterId);
      setCurrentStep(7);
    },
    []
  );

  // ---- Switch chapter within writing editor ----
  const handleSwitchChapter = useCallback(
    (chapterId: string) => {
      setWritingChapterId(chapterId);
    },
    []
  );

  // ---- Knowledge management ----
  const knowledge = project.knowledge ?? [];

  const handleAddKnowledge = useCallback(() => {
    if (!newKnowledgeName.trim() || !newKnowledgeContent.trim()) return;
    const newItem: KnowledgeItem = {
      id: `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name: newKnowledgeName.trim(),
      content: newKnowledgeContent.trim(),
      type: "text",
      size: newKnowledgeContent.length,
      addedAt: Date.now(),
      category: "writing",
    };
    handleNovelUpdate({ knowledge: [...knowledge, newItem] });
    setNewKnowledgeName("");
    setNewKnowledgeContent("");
  }, [newKnowledgeName, newKnowledgeContent, knowledge, handleNovelUpdate]);

  const handleDeleteKnowledge = useCallback((id: string) => {
    handleNovelUpdate({ knowledge: knowledge.filter((k) => k.id !== id) });
  }, [knowledge, handleNovelUpdate]);

  const handleImportFile = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const newItem: KnowledgeItem = {
        id: `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name.replace(/\.[^.]+$/, ""),
        content: text,
        type: file.name.split(".").pop() || "txt",
        size: text.length,
        addedAt: Date.now(),
        category: "writing",
      };
      handleNovelUpdate({ knowledge: [...knowledge, newItem] });
    } catch (err) {
      // silently fail
    }
    e.target.value = "";
  }, [knowledge, handleNovelUpdate]);

  // ---- Stats for export ----
  const stats = useMemo(() => {
    const charCount = project.characters.length;
    const chapterCount = project.chapters.length;
    let totalWords = 0;
    for (const ch of project.chapters) {
      totalWords += countWords(ch.content);
    }
    return { charCount, chapterCount, totalWords };
  }, [project.characters, project.chapters]);

  // ==================== Render ====================

  return (
    <div style={styles.root}>
      {/* ======== Title Bar ======== */}
      <div style={styles.titleBar}>
        <div style={styles.titleLeft}>
          <BookOpen size={18} color="#c5a45d" />
          <input
            style={styles.titleInput}
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
            onBlur={handleTitleBlur}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            }}
            placeholder="输入小说标题..."
          />
        </div>
        <div style={styles.titleCenter}>
          <span style={styles.stepIndicator}>
            步骤 {currentStep + 1} / 6
          </span>
        </div>
        <div style={styles.titleRight}>
          <button
            style={styles.saveBtn}
            onClick={handleSave}
            title="保存"
          >
            {saving ? (
              <Loader2 size={14} className="spin" />
            ) : (
              <Save size={14} />
            )}
            {saving ? "已保存" : "保存"}
          </button>
        </div>
      </div>

      {/* ======== Body ======== */}
      <div style={styles.body}>
        {/* ---- Step Navigation Sidebar ---- */}
        <aside style={styles.sidebar}>
          <div style={styles.stepList}>
            {STEPS.map((step) => {
              const active = currentStep === step.key;
              const done = step.checkComplete(project);
              return (
                <button
                  key={step.key}
                  style={{
                    ...styles.stepBtn,
                    ...(active ? styles.stepBtnActive : {}),
                  }}
                  onClick={() => setCurrentStep(step.key)}
                >
                  <span style={styles.stepIcon}>{step.icon}</span>
                  <span style={styles.stepLabel}>{step.label}</span>
                  {done && (
                    <Check size={13} color="#7cc98a" style={{ flexShrink: 0 }} />
                  )}
                </button>
              );
            })}

            {/* Step 7: Writing (only when a chapter is selected) */}
            {writingChapterId && (
              <button
                style={{
                  ...styles.stepBtn,
                  ...(currentStep === 7 ? styles.stepBtnActive : {}),
                }}
                onClick={() => setCurrentStep(7)}
              >
                <span style={styles.stepIcon}>
                  <PenLine size={16} />
                </span>
                <span style={styles.stepLabel}>写作编辑器</span>
              </button>
            )}
          </div>

          {/* ---- Knowledge Base Section ---- */}
          <div style={{ borderTop: "1px solid rgba(197, 164, 93, 0.1)", marginTop: 8 }}>
            <button
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                width: "100%",
                padding: "8px 12px",
                background: "transparent",
                border: "none",
                color: "#a09880",
                fontSize: 12,
                cursor: "pointer",
              }}
              onClick={() => setShowKnowledge(!showKnowledge)}
            >
              {showKnowledge ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              <Database size={13} />
              <span>知识库</span>
              {knowledge.length > 0 && (
                <span style={{ marginLeft: "auto", fontSize: 11, color: "rgba(197,164,93,0.5)" }}>
                  {knowledge.length}
                </span>
              )}
            </button>
            {showKnowledge && (
              <div style={{ padding: "0 8px 8px" }}>
                {/* File upload */}
                <label style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "6px 10px",
                  border: "1px dashed rgba(197, 164, 93, 0.2)",
                  borderRadius: 6,
                  cursor: "pointer",
                  fontSize: 11,
                  color: "#7a7360",
                  marginBottom: 6,
                }}>
                  <Upload size={11} />
                  导入文件
                  <input type="file" accept=".txt,.md,.json" onChange={handleImportFile} style={{ display: "none" }} />
                </label>
                {/* Knowledge items */}
                {knowledge.map((k) => (
                  <div key={k.id} style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "4px 8px",
                    fontSize: 11,
                    color: "#a09880",
                    borderRadius: 4,
                    background: "rgba(197, 164, 93, 0.04)",
                    marginBottom: 3,
                  }}>
                    <FileText size={10} style={{ flexShrink: 0 }} />
                    <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={k.name}>
                      {k.name}
                    </span>
                    <button
                      style={{ background: "transparent", border: "none", color: "#666", cursor: "pointer", padding: 2 }}
                      onClick={() => handleDeleteKnowledge(k.id)}
                    >
                      <Trash2 size={10} />
                    </button>
                  </div>
                ))}
                {/* Add manually */}
                <div style={{ marginTop: 6 }}>
                  <input
                    type="text"
                    value={newKnowledgeName}
                    onChange={(e) => setNewKnowledgeName(e.target.value)}
                    placeholder="名称"
                    style={{ width: "100%", padding: "4px 6px", background: "rgba(9,9,8,0.5)", border: "1px solid rgba(197,164,93,0.1)", borderRadius: 4, color: "#ece6d2", fontSize: 11, marginBottom: 4 }}
                  />
                  <textarea
                    value={newKnowledgeContent}
                    onChange={(e) => setNewKnowledgeContent(e.target.value)}
                    placeholder="内容..."
                    rows={3}
                    style={{ width: "100%", padding: "4px 6px", background: "rgba(9,9,8,0.5)", border: "1px solid rgba(197,164,93,0.1)", borderRadius: 4, color: "#ece6d2", fontSize: 11, resize: "vertical" }}
                  />
                  <button
                    style={{ marginTop: 4, padding: "4px 8px", background: "rgba(197,164,93,0.1)", border: "1px solid rgba(197,164,93,0.2)", borderRadius: 4, color: "#c5a45d", fontSize: 11, cursor: "pointer", width: "100%" }}
                    onClick={handleAddKnowledge}
                    disabled={!newKnowledgeName.trim() || !newKnowledgeContent.trim()}
                  >
                    <Plus size={10} style={{ marginRight: 3 }} />
                    添加知识
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* ---- Export Section ---- */}
          <div style={styles.exportSection}>
            <div style={styles.exportStats}>
              <span>{stats.charCount} 个角色</span>
              <span>{stats.chapterCount} 个章节</span>
              <span>{stats.totalWords.toLocaleString()} 字</span>
            </div>
            <button
              style={{
                ...styles.exportBtn,
                ...(stats.charCount === 0 || stats.chapterCount === 0
                  ? styles.exportBtnDisabled
                  : {}),
              }}
              disabled={stats.charCount === 0 || stats.chapterCount === 0}
              onClick={onExportToAudiobook}
              title="将小说项目导出为有声书工作区"
            >
              <Volume2 size={15} />
              生成有声书
            </button>
            {onExportToVideobook && (
              <button
                style={{
                  ...styles.exportBtn,
                  ...(stats.charCount === 0 || stats.chapterCount === 0
                    ? styles.exportBtnDisabled
                    : {}),
                  background: "linear-gradient(135deg, rgba(100, 180, 255, 0.9), rgba(60, 100, 200, 0.9))",
                }}
                disabled={stats.charCount === 0 || stats.chapterCount === 0}
                onClick={onExportToVideobook}
                title="将小说项目导出为漫剧工作区"
              >
                <Film size={15} />
                生成漫剧
              </button>
            )}
          </div>
        </aside>

        {/* ---- Main Content Area ---- */}
        <main style={currentStep === 5 ? styles.mainStep : styles.main}>
          {currentStep === 0 && (
            <StepInspiration
              project={project}
              onUpdate={handleNovelUpdate}
              apiKey={apiKey}
              customPrompts={customPrompts}
            />
          )}
          {currentStep === 1 && (
            <StepWorldBuilding
              project={project}
              onUpdate={handleNovelUpdate}
              apiKey={apiKey}
            />
          )}
          {currentStep === 2 && (
            <StepCharacters
              project={project}
              onUpdate={handleNovelUpdate}
              apiKey={apiKey}
              customPrompts={customPrompts}
            />
          )}
          {currentStep === 3 && (
            <StepCharacterDesign
              project={project}
              onUpdate={handleNovelUpdate}
              apiKey={apiKey}
            />
          )}
          {currentStep === 4 && (
            <StepOutline
              project={project}
              onUpdate={handleNovelUpdate}
              apiKey={apiKey}
              customPrompts={customPrompts}
            />
          )}
          {currentStep === 5 && (
            <StepStoryboardPreplan
              project={project}
              onUpdate={handleNovelUpdate}
            />
          )}
          {currentStep === 6 && (
            <StepChapters
              project={project}
              onUpdate={handleNovelUpdate}
              apiKey={apiKey}
              onEnterWriting={handleEnterWriting}
              customPrompts={customPrompts}
            />
          )}
          {currentStep === 7 && writingChapterId && (
            <StepWriting
              project={project}
              chapterId={writingChapterId}
              onUpdate={handleNovelUpdate}
              apiKey={apiKey}
              onBack={() => setCurrentStep(6)}
              onSwitchChapter={handleSwitchChapter}
              customPrompts={customPrompts}
              onSave={onSave}
              onExportToAudiobook={onExportToAudiobook}
            />
          )}
        </main>
      </div>
    </div>
  );
}

// ==================== Styles ====================

const styles: Record<string, React.CSSProperties> = {
  root: {
    display: "flex",
    flexDirection: "column",
    flex: "1 1 0%",
    minWidth: 0,
    minHeight: 0,
    background: "#080807",
    color: "#ece6d2",
    fontFamily: "inherit",
  },

  // ---- Title Bar ----
  titleBar: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "0 16px",
    height: 48,
    minHeight: 48,
    borderBottom: "1px solid rgba(197, 164, 93, 0.18)",
    background: "rgba(13, 13, 11, 0.92)",
    flexShrink: 0,
  },
  titleLeft: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  titleInput: {
    background: "transparent",
    border: "none",
    outline: "none",
    color: "#f2ead5",
    fontSize: 16,
    fontWeight: 700,
    fontFamily: "inherit",
    flex: 1,
    minWidth: 0,
    padding: "4px 0",
  },
  titleCenter: {
    display: "flex",
    alignItems: "center",
    flexShrink: 0,
  },
  stepIndicator: {
    color: "rgba(197, 164, 93, 0.6)",
    fontSize: 12,
    fontWeight: 600,
  },
  titleRight: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    flex: 1,
    justifyContent: "flex-end",
  },
  saveBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    padding: "6px 14px",
    border: "1px solid rgba(197, 164, 93, 0.3)",
    borderRadius: 6,
    background: "rgba(197, 164, 93, 0.08)",
    color: "#c5a45d",
    fontSize: 12,
    fontWeight: 600,
    cursor: "pointer",
    transition: "background 160ms ease",
    fontFamily: "inherit",
  },

  // ---- Body Layout ----
  body: {
    display: "flex",
    flex: 1,
    minHeight: 0,
    overflow: "hidden",
  },

  // ---- Sidebar ----
  sidebar: {
    display: "flex",
    flexDirection: "column",
    width: 200,
    minWidth: 200,
    borderRight: "1px solid rgba(197, 164, 93, 0.12)",
    background: "rgba(9, 9, 8, 0.6)",
    flexShrink: 0,
    overflow: "hidden",
  },
  stepList: {
    display: "flex",
    flexDirection: "column",
    gap: 2,
    padding: "10px 8px",
    flex: 1,
    overflowY: "auto",
  },
  stepBtn: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    width: "100%",
    padding: "9px 10px",
    border: "none",
    borderRadius: 6,
    background: "transparent",
    color: "rgba(236, 230, 210, 0.55)",
    fontSize: 13,
    fontWeight: 500,
    cursor: "pointer",
    transition: "all 160ms ease",
    fontFamily: "inherit",
    textAlign: "left",
  },
  stepBtnActive: {
    background: "rgba(197, 164, 93, 0.12)",
    color: "#c5a45d",
    fontWeight: 600,
  },
  stepIcon: {
    display: "flex",
    alignItems: "center",
    flexShrink: 0,
    width: 18,
  },
  stepLabel: {
    flex: 1,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },

  // ---- Export Section ----
  exportSection: {
    borderTop: "1px solid rgba(197, 164, 93, 0.12)",
    padding: "12px 8px",
    display: "flex",
    flexDirection: "column",
    gap: 8,
    flexShrink: 0,
  },
  exportStats: {
    display: "flex",
    flexDirection: "column",
    gap: 2,
    fontSize: 11,
    color: "rgba(197, 164, 93, 0.45)",
    padding: "0 2px",
  },
  exportBtn: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    width: "100%",
    padding: "9px 12px",
    border: "none",
    borderRadius: 6,
    background: "linear-gradient(135deg, rgba(197, 164, 93, 0.96), rgba(122, 88, 33, 0.96))",
    color: "#080807",
    fontSize: 13,
    fontWeight: 700,
    cursor: "pointer",
    transition: "opacity 160ms ease",
    fontFamily: "inherit",
  },
  exportBtnDisabled: {
    opacity: 0.4,
    cursor: "not-allowed",
  },

  // ---- Main Content ----
  main: {
    flex: 1,
    minWidth: 0,
    minHeight: 0,
    overflow: "auto",
    padding: "16px 20px",
    display: "flex",
    flexDirection: "column",
  },
  mainStep: {
    flex: 1,
    minWidth: 0,
    minHeight: 0,
    overflow: "auto",
    display: "flex",
    flexDirection: "column",
  },
};
