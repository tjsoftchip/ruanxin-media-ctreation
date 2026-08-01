import { useState, useCallback, useEffect, useRef } from "react";
import { Video, Upload, List, Image, Layout, Clapperboard, AudioLines, Download, Save, Play, Loader2, User } from "lucide-react";
import type { StoredVideobookWorkspace } from "../../types/novel";
import StepImport from "./StepImport";
import StepScenes from "./StepScenes";
import StepCharacters from "./StepCharacters";
import StepImages from "./StepImages";
import StepCompose from "./StepCompose";
import StepVideo from "./StepVideo";
import StepAudio from "./StepAudio";
import StepRender from "./StepRender";

interface TaskItem {
  id: string;
  type: string;
  status: "pending" | "running" | "completed" | "failed";
  error?: string;
  createdAt: string;
}

interface VideobookConsoleProps {
  workspace: StoredVideobookWorkspace;
  onPatch: (updates: Partial<StoredVideobookWorkspace>) => void;
  onSave: () => void;
}

const STEPS = [
  { key: 0, label: "导入", icon: Upload },
  { key: 1, label: "场景", icon: List },
  { key: 2, label: "角色", icon: User },
  { key: 3, label: "图片", icon: Image },
  { key: 4, label: "排版", icon: Layout },
  { key: 5, label: "音频", icon: AudioLines },
  { key: 6, label: "视频", icon: Clapperboard },
  { key: 7, label: "合成", icon: Download },
];

export default function VideobookConsole({ workspace, onPatch, onSave }: VideobookConsoleProps) {
  const [currentStep, setCurrentStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [pipelineRunning, setPipelineRunning] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    pollRef.current = setInterval(async () => {
      try {
        const res = await fetch(`/api/videobook/${workspace.id}/tasks`);
        if (res.ok) {
          const data: TaskItem[] = await res.json();
          setTasks(data.filter((t) => t.status !== "completed"));
        }
      } catch { /* ignore */ }
    }, 5000);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [workspace.id]);

  const handleUpdate = useCallback(
    (updates: Partial<StoredVideobookWorkspace>) => {
      onPatch({ ...updates, updatedAt: new Date().toISOString() });
    },
    [onPatch]
  );

  const handleSave = useCallback(async () => {
    setSaving(true);
    try {
      await onSave();
    } finally {
      setSaving(false);
    }
  }, [onSave]);

  const handlePipeline = useCallback(async () => {
    setPipelineRunning(true);
    try {
      const res = await fetch(`/api/videobook/${workspace.id}/pipeline`, { method: "POST" });
      if (!res.ok) { alert("启动流水线失败"); return; }
      const data = await res.json();
      alert(`流水线已启动！\n共 ${data.taskIds.length} 个任务: ${data.steps.join(" → ")}`);
    } catch {
      alert("启动流水线失败");
    } finally {
      setPipelineRunning(false);
    }
  }, [workspace.id]);

  const activeTasks = tasks.filter((t) => t.status === "pending" || t.status === "running");
  const failedTasks = tasks.filter((t) => t.status === "failed");

  return (
    <div className="videobook-console">
      <div className="videobook-titlebar">
        <Video size={16} color="#c5a45d" />
        <input value={workspace.name} onChange={(e) => handleUpdate({ name: e.target.value })} />
        <span className="stats">
          {workspace.scenes.length} 场景 · {workspace.characters.length} 角色
        </span>
        {activeTasks.length > 0 && (
          <span className="task-info">
            <Loader2 size={12} className="spin" />
            {activeTasks.length} 任务进行中
          </span>
        )}
        {failedTasks.length > 0 && (
          <span className="task-error">
            {failedTasks.length} 失败
          </span>
        )}
        <div style={{ flex: 1 }} />
        <span className="status-badge">{workspace.status}</span>
        <button type="button" className="videobook-btn-ghost" onClick={handlePipeline}
          disabled={pipelineRunning || activeTasks.length > 0}
          style={{ opacity: (pipelineRunning || activeTasks.length > 0) ? 0.5 : 1 }}>
          <Play size={14} /> {pipelineRunning ? "启动中..." : "一键全流程"}
        </button>
        <button type="button" className="videobook-btn-gold" onClick={handleSave} disabled={saving}
          style={{ padding: "4px 12px", fontSize: 12, opacity: saving ? 0.5 : 1 }}>
          <Save size={14} /> {saving ? "保存中..." : "保存"}
        </button>
      </div>
      <div className="videobook-body">
        <aside className="videobook-sidebar">
          {STEPS.map((step) => (
            <button key={step.key} type="button"
              className={`videobook-step-btn${currentStep === step.key ? " active" : ""}`}
              onClick={() => setCurrentStep(step.key)}>
              <step.icon size={14} />
              <span>{step.label}</span>
            </button>
          ))}
        </aside>
        <main className="videobook-main">
          {currentStep === 0 && (
            <StepImport workspace={workspace} onUpdate={handleUpdate} onNext={() => setCurrentStep(1)} />
          )}
          {currentStep === 1 && <StepScenes workspace={workspace} onUpdate={handleUpdate} />}
          {currentStep === 2 && <StepCharacters workspace={workspace} onUpdate={handleUpdate} />}
          {currentStep === 3 && <StepImages workspace={workspace} onUpdate={handleUpdate} />}
          {currentStep === 4 && <StepCompose workspace={workspace} onUpdate={handleUpdate} />}
          {currentStep === 5 && <StepAudio workspace={workspace} onUpdate={handleUpdate} />}
          {currentStep === 6 && <StepVideo workspace={workspace} onUpdate={handleUpdate} />}
          {currentStep === 7 && (
            <StepRender workspaceId={workspace.id} workspaceName={workspace.name} />
          )}
        </main>
      </div>
    </div>
  );
}
