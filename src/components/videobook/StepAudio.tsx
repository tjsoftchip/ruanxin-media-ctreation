import { useState, useRef, type ReactNode } from "react";
import { AudioLines, Play, Square, Loader2, MessageSquare, Mic, Music, CheckCircle2, XCircle, Clock } from "lucide-react";
import type { StoredVideobookWorkspace, VideobookScene, VideobookUtterance, VideobookUtteranceKind } from "../../types/novel";

interface StepAudioProps {
  workspace: StoredVideobookWorkspace;
  onUpdate: (ws: Partial<StoredVideobookWorkspace>) => void;
}

export default function StepAudio({ workspace, onUpdate }: StepAudioProps) {
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [generatingScene, setGeneratingScene] = useState<string | null>(null);
  const [batchLoading, setBatchLoading] = useState(false);

  const targetScenes = workspace.scenes.filter(
    (s) => s.audioStatus !== "ready" && (s.audioSource || workspace.defaultAudioSource || "tts") === "tts"
  );

  const kindLabelMap: Record<VideobookUtteranceKind, string> = { dialogue: "台词", voiceover: "旁白", sfx: "音效" };
  const kindColorMap: Record<VideobookUtteranceKind, string> = { dialogue: "#4ade80", voiceover: "#c5a45d", sfx: "#60a5fa" };
  const kindIconMap: Record<VideobookUtteranceKind, ReactNode> = {
    dialogue: <MessageSquare size={11} />,
    voiceover: <Mic size={11} />,
    sfx: <Music size={11} />,
  };

  async function generateScene(sceneId: string) {
    if (batchLoading || generatingScene !== null) return;
    setGeneratingScene(sceneId);
    try {
      const res = await fetch(`/api/videobook/${workspace.id}/scenes/${sceneId}/audio`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
      });
      if (!res.ok) throw new Error("生成失败");
      const data = await res.json();
      if (data.scene) {
        onUpdate({
          scenes: workspace.scenes.map((s) => s.id === sceneId ? data.scene : s),
        });
      }
    } catch (e) {
      alert(e instanceof Error ? e.message : "生成失败");
    } finally {
      setGeneratingScene(null);
    }
  }

  async function generateAll() {
    if (generatingScene !== null) return;
    setBatchLoading(true);
    let success = 0;
    let total = 0;
    let updatedScenes = [...workspace.scenes];
    try {
      for (const scene of targetScenes) {
        const res = await fetch(`/api/videobook/${workspace.id}/scenes/${scene.id}/audio`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
        });
        if (!res.ok) throw new Error(`场景「${scene.title}」生成失败`);
        const data = await res.json();
        if (data.scene) {
          updatedScenes = updatedScenes.map((s) => s.id === scene.id ? data.scene : s);
          success += data.success ?? 0;
          total += data.total ?? 0;
        }
      }
      onUpdate({ scenes: updatedScenes });
      window.alert(`音频生成完成！成功: ${success}/${total}`);
    } catch (e) {
      onUpdate({ scenes: updatedScenes });
      window.alert(e instanceof Error ? `生成出错: ${e.message}` : "生成出错");
    } finally {
      setBatchLoading(false);
    }
  }

  const audioRef = useRef<HTMLAudioElement | null>(null);

  function playUttAudio(uttId: string, url: string) {
    if (playingId === uttId) {
      audioRef.current?.pause();
      audioRef.current = null;
      setPlayingId(null);
      return;
    }
    audioRef.current?.pause();
    setPlayingId(uttId);
    const audio = new Audio("/api/files/" + encodeURIComponent(url));
    audioRef.current = audio;
    audio.onended = () => {
      audioRef.current = null;
      setPlayingId(null);
    };
    audio.play().catch(() => {
      audioRef.current = null;
      setPlayingId(null);
    });
  }

  function charName(utt: VideobookUtterance): string {
    if (utt.kind === "sfx") return "音效";
    if (utt.kind === "voiceover") return "旁白";
    if (utt.characterId) {
      const ch = workspace.characters.find((c) => c.id === utt.characterId);
      if (ch) return ch.name;
    }
    return "角色";
  }

  function statusIcon(utt: VideobookUtterance): ReactNode {
    switch (utt.audioStatus) {
      case "ready": return <CheckCircle2 size={13} color="#4ade80" />;
      case "generating": return <Loader2 size={13} color="#c5a45d" className="spin" />;
      case "error": return <XCircle size={13} color="#ef4444" />;
      default: return <Clock size={13} color="#9a937d" />;
    }
  }

  function sceneTotalDuration(scene: VideobookScene): number | null {
    if (scene.audioStatus !== "ready") return null;
    const uttTotal = (scene.utterances || [])
      .filter((u) => u.audioDuration !== undefined)
      .reduce((sum, u) => sum + (u.audioDuration || 0), 0);
    return uttTotal > 0 ? uttTotal : (scene.audioDuration || 0);
  }

  return (
    <div>
      <h3 className="videobook-section-title">场景台词音频</h3>
      <p className="videobook-text-secondary">逐条生成台词音频，累加时长将驱动视频时长</p>

      <button type="button" className="videobook-btn-gold" onClick={generateAll} disabled={batchLoading || generatingScene !== null || targetScenes.length === 0}>
        {batchLoading ? <Loader2 size={14} className="spin" /> : null}
        {batchLoading ? "生成中..." : `一键生成所有台词 (${targetScenes.length} 个待处理)`}
      </button>

      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 16 }}>
        {workspace.scenes.map((scene) => {
          const utts = scene.utterances || [];
          const total = sceneTotalDuration(scene);
          const busy = generatingScene === scene.id;
          return (
            <div key={scene.id} className="videobook-card" style={{ padding: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <AudioLines size={20} className="videobook-icon-muted" />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ color: "#f2ead5", fontWeight: 500, fontSize: 13 }}>
                    {scene.title}{" "}
                    <span className="videobook-text-muted" style={{ fontSize: 10, fontWeight: 400 }}>
                      {total !== null ? `(总时长: ${total.toFixed(1)}s)` : "(待生成)"}
                    </span>
                  </div>
                  <div className="videobook-text-muted" style={{ fontSize: 10 }}>
                    {utts.length} 条台词 | 来源: {scene.audioSource === "none" ? "背景音乐" : "TTS"} | 状态: {scene.audioStatus}
                  </div>
                </div>
                <button type="button"
                  className="videobook-btn-gold"
                  style={{ padding: "4px 10px", fontSize: 11 }}
                  disabled={busy || batchLoading}
                  onClick={() => generateScene(scene.id)}>
                  {busy ? <Loader2 size={12} className="spin" /> : null}
                  {busy ? "生成中..." : "生成该场景"}
                </button>
              </div>

              {utts.length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 10 }}>
                  {utts.map((utt) => (
                    <div key={utt.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 6px", borderRadius: 4, background: "rgba(9,9,8,0.4)" }}>
                      <span style={{
                        fontSize: 10, padding: "1px 5px", borderRadius: 3, whiteSpace: "nowrap",
                        color: kindColorMap[utt.kind],
                        border: `1px solid ${kindColorMap[utt.kind]}`,
                        background: `${kindColorMap[utt.kind]}1a`,
                        display: "inline-flex", alignItems: "center", gap: 3,
                      }}>
                        {kindIconMap[utt.kind]}
                        {kindLabelMap[utt.kind]}
                      </span>
                      <span style={{ color: "#f2ead5", fontSize: 11, whiteSpace: "nowrap", width: 64, overflow: "hidden", textOverflow: "ellipsis" }}>
                        {charName(utt)}
                      </span>
                      <span className="videobook-text-muted" style={{ flex: 1, minWidth: 0, fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {utt.kind === "sfx" ? (utt.description || "") : (utt.text || "")}
                        {utt.audioDuration !== undefined ? ` (${utt.audioDuration.toFixed(1)}s)` : ""}
                      </span>
                      {statusIcon(utt)}
                      {utt.audioUrl && (
                        <button type="button"
                          className={playingId === utt.id ? "videobook-btn-danger" : "videobook-btn-ghost"}
                          style={{ padding: "2px 8px", fontSize: 11 }}
                          onClick={() => playUttAudio(utt.id, utt.audioUrl!)}>
                          {playingId === utt.id ? <Square size={11} /> : <Play size={11} />}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
