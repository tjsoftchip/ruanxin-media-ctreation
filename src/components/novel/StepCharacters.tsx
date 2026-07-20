// ============================================================
// Step 2 — 角色创建：AI 生成 / 手动添加角色，配置音色
// ============================================================

import { useState, useCallback, useRef, useEffect } from "react";
import {
  Sparkles,
  Plus,
  Trash2,
  Mic2,
  Upload,
  Play,
  Loader2,
  X,
  Users,
  Volume2,
} from "lucide-react";
import type {
  NovelCharacter,
  NovelProject,
  CharacterVoiceConfig,
  PromptTemplate,
} from "../../types/novel";
import { CHARACTER_PROMPT } from "./novelPrompts";
import { callLLM, buildPrompt, buildKnowledgeContext } from "./aiService";
import { PromptTemplateSelector, KnowledgeSelector, TokenDisplay, DEFAULT_TEMPLATES } from "./SharedComponents";
import RelationshipDiagram from "./RelationshipDiagram";

// ==================== Props ====================

interface StepCharactersProps {
  project: NovelProject;
  onUpdate: (updates: Partial<NovelProject>) => void;
  apiKey: string;
  customPrompts?: PromptTemplate[];
}

// ==================== Helpers ====================

function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

function blankCharacter(): NovelCharacter {
  return {
    id: uid(),
    name: "",
    gender: "",
    age: "",
    role: "主角",
    personality: "",
    background: "",
    relationships: "",
    appearance: "",
    distinctiveFeatures: "",
    occupation: "",
    motivation: "",
    strengths: "",
    weaknesses: "",
    characterArc: "",
    voiceConfig: {
      mode: "design",
      voiceDescription: "",
      defaultStyle: "",
      defaultTags: [],
    },
  };
}

/**
 * Parse AI response into NovelCharacter array.
 * Looks for 【角色】 blocks and parses fields.
 */
function parseCharactersFromAI(text: string): NovelCharacter[] {
  // 先用精确格式解析
  const result = tryParseExact(text);
  if (result.length > 0) return result;
  // 回退：更宽松的格式解析
  const lenient = tryParseLenient(text);
  if (lenient.length > 0) return lenient;
  // 最终回退：通过常见中文名模式提取角色
  return tryParseByNames(text);
}

function tryParseExact(text: string): NovelCharacter[] {
  const blocks = text.split(/【角色】/g).slice(1);
  const results: NovelCharacter[] = [];

  for (const block of blocks) {
    const get = (label: string): string => {
      const re = new RegExp(`${label}[：:](.+)`, "m");
      const m = block.match(re);
      return m?.[1]?.trim() ?? "";
    };

    const name = get("角色名");
    if (!name) continue;

    const fields: Record<string, string> = {};
    for (const [canonical, aliases] of Object.entries(FIELD_ALIASES)) {
      for (const alias of aliases) {
        const v = get(alias);
        if (v) { fields[canonical] = v; break; }
      }
    }

    results.push({
      id: uid(),
      name,
      gender: fields["性别"] || "",
      age: fields["年龄"] || "",
      role: fields["角色定位"] || "主角",
      personality: fields["性格特点"] || "",
      background: fields["背景故事"] || "",
      relationships: fields["关系"] || "",
      appearance: fields["外观描述"] || "",
      distinctiveFeatures: fields["标志性特征"] || "",
      occupation: fields["职业"] || "",
      motivation: fields["动机"] || "",
      strengths: fields["优势"] || "",
      weaknesses: fields["弱点"] || "",
      characterArc: fields["角色成长弧线"] || "",
      voiceConfig: buildVoiceConfig(fields),
    });
  }

  return results;
}

// 角色字段标签别名映射（宽泛匹配）
const FIELD_ALIASES: Record<string, string[]> = {
  角色名: ["角色名", "角色名称", "姓名", "名字", "名称", "角色"],
  性别: ["性别"],
  年龄: ["年龄"],
  角色定位: ["角色定位", "定位", "角色类型", "身份定位"],
  性格特点: ["性格特点", "性格", "个性", "性格特征", "人物性格"],
  背景故事: ["背景故事", "背景", "身世", "经历", "过往", "生平"],
  外观描述: ["外观描述", "外貌描述", "外观", "外貌", "长相", "形象", "外表", "相貌", "容貌", "形貌"],
  标志性特征: ["标志性特征", "特征", "显著特征", "独特特征"],
  职业: ["职业", "身份", "门派", "所属", "江湖身份"],
  动机: ["动机", "目标", "动机/目标", "愿望", "追求", "目的", "核心动机"],
  优势: ["优势", "优点", "长处", "擅长", "强项", "优势能力"],
  弱点: ["弱点", "缺点", "缺陷", "不足", "软肋", "短板", "弱点缺陷"],
  角色成长弧线: ["角色成长弧线", "成长弧线", "成长", "人物弧光", "角色变化", "发展", "心路历程"],
  关系: ["关系", "人际关系", "关联角色", "其他关系", "人物关系"],
  // 音色配置相关（映射到 voiceConfig）
  音色描述: ["音色描述", "文字描述生成参考", "克隆音色描述", "voiceDescription", "声音描述", "声线描述"],
  默认风格: ["默认风格", "默认说话风格", "说话风格", "语气风格", "defaultStyle"],
  标签: ["标签", "默认标签", "defaultTags", "情感标签"],
};

function tryParseLenient(text: string): NovelCharacter[] {
  // 按连续空行或显式的角色标记拆分块
  const hasExplicitMarkers = /【角色[^】]*】|##\s*角色|\*\*角色[^:：]*[：:]|角色[一二三四五六七八九十]+[：:]/.test(text);
  let blocks: string[];
  if (hasExplicitMarkers) {
    blocks = text.split(/【角色[^】]*】|##\s*角色|\*\*角色[^:：]*[：:]|角色[一二三四五六七八九十]+[：:]/).filter(Boolean).map(s => s.trim()).filter(s => s.length > 10);
  } else {
    // 按两个以上连续换行拆块，优先保留含 "标签：值" 对的块，若没有则取所有长块
    const rawBlocks = text.split(/\n{2,}/).map(s => s.trim()).filter(s => s.length > 10);
    const labeled = rawBlocks.filter(b => /[：:]\s*\S/.test(b));
    blocks = labeled.length > 0 ? labeled : rawBlocks;
  }

  if (blocks.length === 0) blocks = [text];

  const results: NovelCharacter[] = [];

  for (const block of blocks) {
    const fields = extractAllFields(block);
    const name = fields["角色名"];
    if (!name) continue;
    if (results.some(r => r.name === name)) continue;

    results.push({
      id: uid(),
      name,
      gender: fields["性别"] || "",
      age: fields["年龄"] || "",
      role: fields["角色定位"] || "主角",
      personality: fields["性格特点"] || "",
      background: fields["背景故事"] || "",
      relationships: fields["关系"] || "",
      appearance: fields["外观描述"] || "",
      distinctiveFeatures: fields["标志性特征"] || "",
      occupation: fields["职业"] || "",
      motivation: fields["动机"] || "",
      strengths: fields["优势"] || "",
      weaknesses: fields["弱点"] || "",
      characterArc: fields["角色成长弧线"] || "",
      voiceConfig: buildVoiceConfig(fields),
    });
  }

  return results;
}

function extractAllFields(block: string): Record<string, string> {
  const result: Record<string, string> = {};
  const lines = block.split("\n");
  let currentLabel = "";
  let currentValue = "";

  for (const line of lines) {
    const m = line.match(/^\s*[*#\-]?\s*(.+?)[：:]\s*(.*)$/);
    if (m) {
      // 有标签：保存上一个标签值，开始新标签
      if (currentLabel && currentValue.trim()) {
        const labelClean = currentLabel.replace(/[*#]+/g, "").trim();
        const valueClean = currentValue.trim().replace(/\*\*$/g, "").trim();
        storeField(result, labelClean, valueClean);
      }
      currentLabel = m[1].replace(/[*#]+/g, "").trim();
      currentValue = m[2];
    } else if (currentLabel && line.trim()) {
      // 续行：追加到当前值
      currentValue += "\n" + line.trim();
    }
  }
  // 保存最后一个标签值
  if (currentLabel && currentValue.trim()) {
    const labelClean = currentLabel.replace(/[*#]+/g, "").trim();
    const valueClean = currentValue.trim().replace(/\*\*$/g, "").trim();
    storeField(result, labelClean, valueClean);
  }

  return result;
}

function storeField(result: Record<string, string>, label: string, value: string) {
  for (const [canonical, aliases] of Object.entries(FIELD_ALIASES)) {
    if (aliases.some(a => label.includes(a))) {
      if (!result[canonical]) {
        result[canonical] = value;
      }
      return;
    }
  }
}

function buildVoiceConfig(fields: Record<string, string>): CharacterVoiceConfig {
  const voiceDescription = fields["音色描述"] || "";
  const defaultStyle = fields["默认风格"] || "";
  const tagsStr = fields["标签"] || "";
  const defaultTags = tagsStr
    ? tagsStr.split(/[,，、]/).map(s => s.trim()).filter(Boolean)
    : [];
  return {
    mode: voiceDescription ? "design" : "design",
    voiceDescription: voiceDescription || undefined,
    defaultStyle: defaultStyle || undefined,
    defaultTags: defaultTags.length > 0 ? defaultTags : undefined,
  };
}

// 常见中文名模式（当没有标签值对时做最终回退）
const NAME_PATTERNS = [
  /^[\u4e00-\u9fff]{2,4}(?:·[\u4e00-\u9fff]{2,4}){0,2}$/,           // 纯中文2-4字，可选·连接
  /^[\u4e00-\u9fff]{1,4}·[\u4e00-\u9fff]{1,4}$/,                     // X·Y 格式
  /^[\u4e00-\u9fff（）\u4e00-\u9fff·\-]{2,20}$/,                       // 含括号的复杂名
  /^[A-Z][a-z]+(?:·[A-Z][a-z]+)?$/,                                   // 西文名
];

function tryParseByNames(text: string): NovelCharacter[] {
  const blocks = text.split(/\n{3,}/).filter(b => b.trim().length > 10);
  const results: NovelCharacter[] = [];

  for (const block of blocks) {
    const lines = block.split("\n").map(l => l.trim()).filter(Boolean);
    if (lines.length < 2) continue;

    // 找第一个像中文名的行
    const nameIdx = lines.findIndex(l => {
      const clean = l.replace(/^[*#\s]+|[*#\s]+$/g, "").replace(/^\d+\s*[.、．]/, "").trim();
      return NAME_PATTERNS.some(p => p.test(clean)) && clean.length >= 2;
    });
    if (nameIdx < 0) continue;
    const name = lines[nameIdx].replace(/^[*#\s]+|[*#\s]+$/g, "").replace(/^\d+\s*[.、．]/, "").trim();
    if (results.some(r => r.name === name)) continue;

    // 取名字后文本作为成长弧线/背景
    const afterName = lines.slice(nameIdx + 1).join("\n").trim();
    // 取第一个角色定位关键词
    const roleKeywords = ["主角", "配角", "反派", "导师", "引路人", "NPC"];
    const role = roleKeywords.find(k => afterName.includes(k)) || "主角";

    // 找动机或目标描述（含"想"/"希望"/"试图"等词的句子）
    const motivationRe = /([^。]*?(?:想|希望|试图|为了|渴望|追求|要|欲)[^。]*。)/g;
    const motivationMatch = afterName.match(motivationRe);
    const personality = afterName.length > 30 ? afterName.substring(0, Math.min(150, afterName.length)) : "";
    const background = afterName.length > 30 ? afterName : "";
    const characterArc = background;

    results.push({
      id: uid(),
      name,
      gender: "",
      age: "",
      role,
      personality,
      background,
      relationships: "",
      appearance: "",
      distinctiveFeatures: "",
      occupation: "",
      motivation: motivationMatch ? motivationMatch.join("") : "",
      strengths: "",
      weaknesses: "",
      characterArc,
      voiceConfig: { mode: "design", voiceDescription: "", defaultStyle: "", defaultTags: [] },
    });
  }

  return results;
}

// ==================== Component ====================

export default function StepCharacters({
  project,
  onUpdate,
  apiKey,
  customPrompts,
}: StepCharactersProps) {
  // 合并自定义提示词和默认模板
  const allTemplates = customPrompts && customPrompts.length > 0
    ? (() => {
        const customIds = new Set(customPrompts.map(p => p.id));
        return [...DEFAULT_TEMPLATES.filter(t => !customIds.has(t.id)), ...customPrompts];
      })()
    : DEFAULT_TEMPLATES;

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<NovelCharacter | null>(null);

  // Shared component state
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
  const [selectedKnowledgeIds, setSelectedKnowledgeIds] = useState<Set<string>>(new Set());
  const [lastTokens, setLastTokens] = useState<{ prompt: number; completion: number; total: number } | undefined>();
  const [voiceOptimizing, setVoiceOptimizing] = useState(false);
  const [voiceGenerating, setVoiceGenerating] = useState(false);
  const [audioPlaying, setAudioPlaying] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [showRelationDiagram, setShowRelationDiagram] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const characters = project.characters ?? [];
  // 用 ref 保持最新引用，避免闭包捕获过时数据
  const charactersRef = useRef(characters);
  useEffect(() => { charactersRef.current = characters; }, [characters]);

  // ---- Update characters in project ----
  const updateCharacters = useCallback(
    (next: NovelCharacter[]) => {
      onUpdate({ characters: next });
    },
    [onUpdate]
  );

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
    const items = (project.knowledge ?? []).filter((k) => k.category === "character");
    setSelectedKnowledgeIds(new Set(items.map((k) => k.id)));
  }, [project.knowledge]);
  const handleKnowledgeClearAll = useCallback(() => {
    setSelectedKnowledgeIds(new Set());
  }, []);

  // Build selected prompt content
  const getSelectedPromptContent = useCallback(() => {
    const tpl = allTemplates.find((t) => t.id === selectedTemplateId && t.category === "character");
    return tpl?.content ?? CHARACTER_PROMPT;
  }, [selectedTemplateId, allTemplates]);

  // ---- AI Generate ----
  const handleAIGenerate = useCallback(async () => {
    if (!apiKey) {
      setError("请先配置 API Key");
      return;
    }
    if (!project.title && !project.intro) {
      setError("请先填写书名和简介");
      return;
    }

    setGenerating(true);
    setError(null);

    try {
      const knowledgeContext = selectedKnowledgeIds.size > 0
        ? buildKnowledgeContext((project.knowledge ?? []).filter((k) => selectedKnowledgeIds.has(k.id)))
        : "";
      const prompt = buildPrompt(getSelectedPromptContent(), {
        title: project.title || "未命名",
        intro: project.intro || "暂无简介",
      }) + knowledgeContext;

      const res = await callLLM(
        [{ role: "user", content: prompt }],
        { apiKey, temperature: 0.8 }
      );

      if (res.error) {
        setError(res.error);
        return;
      }

      if (res.tokens) setLastTokens(res.tokens);

      const parsed = parseCharactersFromAI(res.content);
      if (parsed.length === 0) {
        setError("AI 未能生成有效角色，请重试");
        return;
      }

      // 使用 ref 获取最新 characters，避免闭包捕获过时数据
      updateCharacters([...charactersRef.current, ...parsed]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "生成失败，请重试");
    } finally {
      setGenerating(false);
    }
  }, [apiKey, project.title, project.intro, updateCharacters, getSelectedPromptContent]);

  // ---- Manual Add ----
  const handleManualAdd = useCallback(() => {
    updateCharacters([...characters, blankCharacter()]);
  }, [characters, updateCharacters]);

  // ---- Delete ----
  const handleDelete = useCallback(
    (id: string) => {
      updateCharacters(characters.filter((c) => c.id !== id));
      setSelectedIds((prev) => { const next = new Set(prev); next.delete(id); return next; });
      if (editingId === id) {
        setEditingId(null);
        setEditDraft(null);
      }
    },
    [characters, updateCharacters, editingId]
  );

  // ---- Batch Delete ----
  const handleBatchDelete = useCallback(() => {
    if (selectedIds.size === 0) return;
    const count = selectedIds.size;
    if (!confirm(`确定删除选中的 ${count} 个角色吗？`)) return;
    updateCharacters(characters.filter((c) => !selectedIds.has(c.id)));
    setSelectedIds(new Set());
    if (editingId && selectedIds.has(editingId)) {
      setEditingId(null);
      setEditDraft(null);
    }
  }, [selectedIds, characters, updateCharacters, editingId]);

  // ---- Toggle Select ----
  const toggleSelect = useCallback((id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleSelectAll = useCallback(() => {
    if (selectedIds.size === characters.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(characters.map((c) => c.id)));
    }
  }, [selectedIds, characters]);

  // ---- Open Edit Modal ----
  const openEdit = useCallback(
    (char: NovelCharacter) => {
      setEditingId(char.id);
      setEditDraft({ ...char });
    },
    []
  );

  // ---- Save Edit ----
  const saveEdit = useCallback(() => {
    if (!editDraft || !editingId) return;
    updateCharacters(
      characters.map((c) => (c.id === editingId ? editDraft : c))
    );
    setEditingId(null);
    setEditDraft(null);
  }, [editDraft, editingId, characters, updateCharacters]);

  // ---- Cancel Edit ----
  const cancelEdit = useCallback(() => {
    setEditingId(null);
    setEditDraft(null);
  }, []);

  // ---- Edit draft field update ----
  const patchDraft = useCallback(
    (patch: Partial<NovelCharacter>) => {
      if (!editDraft) return;
      setEditDraft({ ...editDraft, ...patch });
    },
    [editDraft]
  );

  // ---- Voice config patch ----
  const patchVoice = useCallback(
    (patch: Partial<CharacterVoiceConfig>) => {
      if (!editDraft) return;
      const current = editDraft.voiceConfig ?? {
        mode: "design" as const,
        voiceDescription: "",
        defaultStyle: "",
        defaultTags: [],
      };
      patchDraft({ voiceConfig: { ...current, ...patch } });
    },
    [editDraft, patchDraft]
  );

  // ---- AI Optimize Voice Description ----
  const handleOptimizeVoice = useCallback(async () => {
    if (!editDraft?.voiceConfig?.voiceDescription?.trim()) return;
    setVoiceOptimizing(true);

    try {
      const res = await fetch("/api/voice-design/optimize", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
        },
        body: JSON.stringify({
          voiceDescription: editDraft.voiceConfig.voiceDescription,
        }),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        throw new Error(`优化失败: HTTP ${res.status} ${errText}`);
      }

      const data = (await res.json()) as { result?: string; error?: string };
      if (data.error) throw new Error(data.error);

      patchVoice({ voiceDescription: data.result ?? "" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "音色优化失败");
    } finally {
      setVoiceOptimizing(false);
    }
  }, [editDraft, apiKey, patchVoice]);

  // ---- Generate Voice Sample ----
  const handleGenerateSample = useCallback(async () => {
    if (!editDraft?.voiceConfig?.voiceDescription?.trim()) {
      setError("请先填写音色描述");
      return;
    }
    setVoiceGenerating(true);
    setError(null);

    try {
      const res = await fetch("/api/tts/voicedesign", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
        },
        body: JSON.stringify({
          voiceDescription: editDraft.voiceConfig.voiceDescription,
          text: "这是一段试听文本，用于验证音色效果。",
        }),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        throw new Error(`生成失败: HTTP ${res.status} ${errText}`);
      }

      const data = (await res.json()) as {
        audioDataUrl?: string;
        error?: string;
      };
      if (data.error) throw new Error(data.error);
      if (!data.audioDataUrl) throw new Error("未返回音频数据");

      patchVoice({ voiceSample: data.audioDataUrl });
    } catch (err) {
      setError(err instanceof Error ? err.message : "试听样本生成失败");
    } finally {
      setVoiceGenerating(false);
    }
  }, [editDraft, apiKey, patchVoice]);

  // ---- Reference Audio Upload ----
  const handleAudioUpload = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result as string;
        patchVoice({
          referenceAudio: dataUrl,
          referenceAudioFileName: file.name,
          referenceAudioMimeType: file.type || "audio/wav",
        });
      };
      reader.readAsDataURL(file);

      // Reset input so the same file can be re-selected
      e.target.value = "";
    },
    [patchVoice]
  );

  // ---- Record Reference Audio ----
  const handleRecordAudio = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : "audio/mp4";
      const recorder = new MediaRecorder(stream, { mimeType });
      const chunks: Blob[] = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: mimeType });

        try {
          // Decode and re-encode as WAV for MiMo compatibility
          const arrayBuf = await blob.arrayBuffer();
          const audioCtx = new AudioContext();
          const audioBuf = await audioCtx.decodeAudioData(arrayBuf);

          const numChannels = audioBuf.numberOfChannels;
          const sampleRate = audioBuf.sampleRate;
          const length = audioBuf.length;
          const bytesPerSample = 2;
          const dataSize = length * numChannels * bytesPerSample;
          const buffer = new ArrayBuffer(44 + dataSize);
          const view = new DataView(buffer);

          // WAV header
          const writeStr = (offset: number, str: string) => {
            for (let i = 0; i < str.length; i++)
              view.setUint8(offset + i, str.charCodeAt(i));
          };
          writeStr(0, "RIFF");
          view.setUint32(4, 36 + dataSize, true);
          writeStr(8, "WAVE");
          writeStr(12, "fmt ");
          view.setUint32(16, 16, true);
          view.setUint16(20, 1, true); // PCM
          view.setUint16(22, numChannels, true);
          view.setUint32(24, sampleRate, true);
          view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
          view.setUint16(32, numChannels * bytesPerSample, true);
          view.setUint16(34, 16, true); // bits per sample
          writeStr(36, "data");
          view.setUint32(40, dataSize, true);

          let offset = 44;
          for (let i = 0; i < length; i++) {
            for (let ch = 0; ch < numChannels; ch++) {
              const sample = audioBuf.getChannelData(ch)[i];
              const clamped = Math.max(-1, Math.min(1, sample));
              view.setInt16(offset, clamped * 0x7fff, true);
              offset += 2;
            }
          }

          const wavBlob = new Blob([buffer], { type: "audio/wav" });
          const reader = new FileReader();
          reader.onload = () => {
            patchVoice({
              referenceAudio: reader.result as string,
              referenceAudioFileName: "recording.wav",
              referenceAudioMimeType: "audio/wav",
            });
          };
          reader.readAsDataURL(wavBlob);
        } catch (decodeErr) {
          setError(
            decodeErr instanceof Error
              ? decodeErr.message
              : "录音处理失败"
          );
        }
      };

      recorder.start();
      // Auto-stop after 10 seconds
      setTimeout(() => {
        if (recorder.state === "recording") recorder.stop();
      }, 10000);
    } catch (micErr) {
      setError(
        micErr instanceof Error ? micErr.message : "无法访问麦克风"
      );
    }
  }, [patchVoice]);

  // ---- Play Audio ----
  const playAudio = useCallback((dataUrl: string, id: string) => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    const audio = new Audio(dataUrl);
    audioRef.current = audio;
    setAudioPlaying(id);
    audio.onended = () => {
      setAudioPlaying(null);
      audioRef.current = null;
    };
    audio.onerror = () => setAudioPlaying(null);
    audio.play().catch(() => setAudioPlaying(null));
  }, []);

  // ---- Role options ----
  const roleOptions = ["主角", "配角", "反派", "导师", "其他"];

  // ==================== Render ====================

  return (
    <div style={styles.container}>
      {/* Hidden file input for audio upload */}
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*"
        style={{ display: "none" }}
        onChange={handleAudioUpload}
      />

      {/* Header */}
      <div style={styles.header}>
        <div style={styles.headerRow}>
          <Users size={18} color="#c5a45d" />
          <h3 style={styles.headerTitle}>角色创建</h3>
          <span style={styles.count}>{characters.length} 个角色</span>
        </div>
        <p style={styles.hint}>
          AI 根据书名和简介生成角色，或手动添加。点击角色卡片编辑详细信息和音色配置。
        </p>
      </div>

      {/* 工具栏：模板选择 + 知识库 */}
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <PromptTemplateSelector
          templates={allTemplates}
          selectedId={selectedTemplateId}
          onSelect={setSelectedTemplateId}
          category="character"
        />
        <KnowledgeSelector
          knowledge={project.knowledge ?? []}
          selectedIds={selectedKnowledgeIds}
          onToggle={handleKnowledgeToggle}
          onSelectAll={handleKnowledgeSelectAll}
          onClearAll={handleKnowledgeClearAll}
          category="character"
        />
      </div>

      {/* Action Buttons */}
      <div style={styles.actions}>
        <button
          style={{
            ...styles.primaryBtn,
            ...(generating || !apiKey ? styles.btnDisabled : {}),
          }}
          disabled={generating || !apiKey}
          onClick={handleAIGenerate}
        >
          {generating ? (
            <>
              <Loader2 size={15} className="spin" />
              生成中...
            </>
          ) : (
            <>
              <Sparkles size={15} />
              AI 生成角色
            </>
          )}
        </button>
        <button style={styles.secondaryBtn} onClick={handleManualAdd}>
          <Plus size={15} />
          手动添加角色
        </button>
        {characters.length >= 2 && (
          <button
            style={styles.secondaryBtn}
            onClick={() => setShowRelationDiagram(true)}
          >
            <Users size={15} />
            关系图
          </button>
        )}
        {characters.length > 0 && (
          <button
            style={styles.secondaryBtn}
            onClick={toggleSelectAll}
          >
            {selectedIds.size === characters.length ? "取消全选" : "全选"}
          </button>
        )}
        {selectedIds.size > 0 && (
          <button
            style={{ ...styles.secondaryBtn, color: "#e88", borderColor: "rgba(238,136,136,0.4)" }}
            onClick={handleBatchDelete}
          >
            <Trash2 size={15} />
            删除选中 ({selectedIds.size})
          </button>
        )}
      </div>

      {/* Token 用量 */}
      <TokenDisplay tokens={lastTokens} />

      {/* Error */}
      {error && <div style={styles.error}>{error}</div>}

      {/* Character Grid */}
      {characters.length === 0 ? (
        <div style={styles.empty}>
          <Users size={36} color="rgba(197,164,93,0.3)" />
          <span>暂无角色，点击上方按钮创建</span>
        </div>
      ) : (
        <div style={styles.grid}>
          {characters.map((char) => (
            <div
              key={char.id}
              style={{
                ...styles.card,
                ...(selectedIds.has(char.id) ? { borderColor: "rgba(197,164,93,0.6)", background: "rgba(197,164,93,0.06)" } : {}),
              }}
              onClick={() => openEdit(char)}
            >
              <div style={styles.cardHeader}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={selectedIds.has(char.id)}
                    onClick={(e) => toggleSelect(char.id, e)}
                    onChange={() => {}}
                    style={{ accentColor: "#c5a45d", width: 14, height: 14, cursor: "pointer" }}
                  />
                  <span style={styles.cardName}>{char.name || "未命名"}</span>
                </div>
                <button
                  style={styles.deleteBtn}
                  title="删除角色"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDelete(char.id);
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
              <div style={styles.cardRole}>{char.role}</div>
              <div style={styles.cardMeta}>
                {char.gender && <span>{char.gender}</span>}
                {char.age && <span>· {char.age}</span>}
              </div>
              {char.personality && (
                <div style={styles.cardPreview}>
                  {char.personality.length > 60
                    ? char.personality.slice(0, 60) + "..."
                    : char.personality}
                </div>
              )}
              {char.voiceConfig?.voiceSample && (
                <div style={styles.cardVoiceTag}>
                  <Volume2 size={12} />
                  已配置音色
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* ==================== Narrator Style Section ==================== */}
      <div style={{ marginTop: 24, padding: 16, background: "rgba(13, 13, 11, 0.5)", border: "1px solid rgba(197, 164, 93, 0.12)", borderRadius: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
          <Volume2 size={16} color="#c5a45d" />
          <span style={{ fontSize: 14, fontWeight: 600, color: "#ece6d2" }}>旁白风格配置</span>
          <button
            style={{
              marginLeft: "auto",
              padding: "5px 12px",
              background: "rgba(197, 164, 93, 0.1)",
              border: "1px solid rgba(197, 164, 93, 0.25)",
              borderRadius: 6,
              color: "#c5a45d",
              fontSize: 12,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: 4
            }}
            onClick={() => {
              // 根据世界观自动生成旁白风格
              const wv = project.worldView;
              let description = "自然、清晰的中年" + (wv?.technologyLevel?.era ? "" : "男") + "声，适合长篇叙述。";
              let style = "语速中等，语气沉稳。";

              if (wv?.magicSystem?.description) {
                description = `沉稳浑厚的旁白音色，带有${wv.magicSystem.name || "奇幻"}世界的氛围感。`;
              }
              if (wv?.technologyLevel?.era) {
                description = `${wv.technologyLevel.era}风格的旁白音色，${wv.technologyLevel.description?.substring(0, 30) || "适合科技题材"}。`;
              }
              if (wv?.history?.overview) {
                style = `语速中等偏慢，在历史叙述时放慢节奏，营造厚重感。`;
              }

              onUpdate({
                narratorStyle: {
                  mode: "design",
                  voiceDescription: description,
                  defaultStyle: style,
                  defaultTags: ["旁白", "叙述"]
                }
              });
            }}
          >
            <Sparkles size={12} />
            根据世界观自动生成
          </button>
        </div>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: 200 }}>
            <label style={{ display: "block", fontSize: 12, color: "#a09880", marginBottom: 4 }}>旁白音色描述</label>
            <textarea
              value={project.narratorStyle?.voiceDescription || ""}
              onChange={(e) => onUpdate({ narratorStyle: { ...project.narratorStyle, mode: project.narratorStyle?.mode || "design", voiceDescription: e.target.value } })}
              placeholder="描述旁白的音色特征..."
              rows={2}
              style={{ width: "100%", padding: "8px 10px", background: "rgba(9, 9, 8, 0.6)", border: "1px solid rgba(197, 164, 93, 0.15)", borderRadius: 6, color: "#ece6d2", fontSize: 13, resize: "vertical" }}
            />
          </div>
          <div style={{ flex: 1, minWidth: 200 }}>
            <label style={{ display: "block", fontSize: 12, color: "#a09880", marginBottom: 4 }}>默认说话风格</label>
            <textarea
              value={project.narratorStyle?.defaultStyle || ""}
              onChange={(e) => onUpdate({ narratorStyle: { ...project.narratorStyle, mode: project.narratorStyle?.mode || "design", defaultStyle: e.target.value } })}
              placeholder="描述旁白的说话风格..."
              rows={2}
              style={{ width: "100%", padding: "8px 10px", background: "rgba(9, 9, 8, 0.6)", border: "1px solid rgba(197, 164, 93, 0.15)", borderRadius: 6, color: "#ece6d2", fontSize: 13, resize: "vertical" }}
            />
          </div>
        </div>
      </div>

      {/* ==================== Edit Modal ==================== */}
      {editingId && editDraft && (
        <div style={styles.overlay} onClick={cancelEdit}>
          <div style={styles.modal} onClick={(e) => e.stopPropagation()}>
            {/* Modal Header */}
            <div style={styles.modalHeader}>
              <h3 style={styles.modalTitle}>
                编辑角色 — {editDraft.name || "未命名"}
              </h3>
              <button style={styles.closeBtn} onClick={cancelEdit}>
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div style={styles.modalBody}>
              {/* ---- Basic Info ---- */}
              <div style={styles.section}>
                <div style={styles.sectionTitle}>基本信息</div>
                <div style={styles.fieldRow}>
                  <div style={styles.field}>
                    <label style={styles.label}>角色名</label>
                    <input
                      style={styles.input}
                      value={editDraft.name}
                      onChange={(e) => patchDraft({ name: e.target.value })}
                      placeholder="角色名"
                    />
                  </div>
                  <div style={styles.field}>
                    <label style={styles.label}>性别</label>
                    <input
                      style={styles.input}
                      value={editDraft.gender}
                      onChange={(e) => patchDraft({ gender: e.target.value })}
                      placeholder="男 / 女 / 其他"
                    />
                  </div>
                  <div style={styles.field}>
                    <label style={styles.label}>年龄</label>
                    <input
                      style={styles.input}
                      value={editDraft.age}
                      onChange={(e) => patchDraft({ age: e.target.value })}
                      placeholder="如 25"
                    />
                  </div>
                </div>
                <div style={styles.field}>
                  <label style={styles.label}>角色定位</label>
                  <select
                    style={styles.select}
                    value={editDraft.role}
                    onChange={(e) => patchDraft({ role: e.target.value })}
                  >
                    {roleOptions.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* ---- Personality & Background ---- */}
              <div style={styles.section}>
                <div style={styles.sectionTitle}>性格与背景</div>
                <div style={styles.field}>
                  <label style={styles.label}>性格特点</label>
                  <textarea
                    style={styles.textarea}
                    rows={3}
                    value={editDraft.personality}
                    onChange={(e) =>
                      patchDraft({ personality: e.target.value })
                    }
                    placeholder="描述角色的核心性格特征..."
                  />
                </div>
                <div style={styles.field}>
                  <label style={styles.label}>背景故事</label>
                  <textarea
                    style={styles.textarea}
                    rows={3}
                    value={editDraft.background}
                    onChange={(e) =>
                      patchDraft({ background: e.target.value })
                    }
                    placeholder="角色的过往经历..."
                  />
                </div>
                <div style={styles.field}>
                  <label style={styles.label}>人物关系</label>
                  <textarea
                    style={styles.textarea}
                    rows={2}
                    value={editDraft.relationships}
                    onChange={(e) =>
                      patchDraft({ relationships: e.target.value })
                    }
                    placeholder="与其他角色的关系..."
                  />
                </div>
              </div>

              {/* ---- Appearance & Details ---- */}
              <div style={styles.section}>
                <div style={styles.sectionTitle}>外观与细节</div>
                <div style={styles.field}>
                  <label style={styles.label}>外观描述</label>
                  <textarea
                    style={styles.textarea}
                    rows={2}
                    value={editDraft.appearance}
                    onChange={(e) =>
                      patchDraft({ appearance: e.target.value })
                    }
                    placeholder="身高、体型、发色、穿着等..."
                  />
                </div>
                <div style={styles.field}>
                  <label style={styles.label}>标志性特征</label>
                  <input
                    style={styles.input}
                    value={editDraft.distinctiveFeatures}
                    onChange={(e) =>
                      patchDraft({ distinctiveFeatures: e.target.value })
                    }
                    placeholder="如：左眼有一道疤痕"
                  />
                </div>
                <div style={styles.fieldRow}>
                  <div style={styles.field}>
                    <label style={styles.label}>职业</label>
                    <input
                      style={styles.input}
                      value={editDraft.occupation}
                      onChange={(e) =>
                        patchDraft({ occupation: e.target.value })
                      }
                      placeholder="如：剑修、商人"
                    />
                  </div>
                  <div style={styles.field}>
                    <label style={styles.label}>动机/目标</label>
                    <input
                      style={styles.input}
                      value={editDraft.motivation}
                      onChange={(e) =>
                        patchDraft({ motivation: e.target.value })
                      }
                      placeholder="角色的核心驱动力"
                    />
                  </div>
                </div>
              </div>

              {/* ---- Character Arc ---- */}
              <div style={styles.section}>
                <div style={styles.sectionTitle}>成长弧线</div>
                <div style={styles.fieldRow}>
                  <div style={styles.field}>
                    <label style={styles.label}>优势</label>
                    <input
                      style={styles.input}
                      value={editDraft.strengths}
                      onChange={(e) =>
                        patchDraft({ strengths: e.target.value })
                      }
                      placeholder="角色的长处"
                    />
                  </div>
                  <div style={styles.field}>
                    <label style={styles.label}>弱点</label>
                    <input
                      style={styles.input}
                      value={editDraft.weaknesses}
                      onChange={(e) =>
                        patchDraft({ weaknesses: e.target.value })
                      }
                      placeholder="角色的短板"
                    />
                  </div>
                </div>
                <div style={styles.field}>
                  <label style={styles.label}>角色成长弧线</label>
                  <textarea
                    style={styles.textarea}
                    rows={2}
                    value={editDraft.characterArc}
                    onChange={(e) =>
                      patchDraft({ characterArc: e.target.value })
                    }
                    placeholder="角色在故事中的变化轨迹..."
                  />
                </div>
              </div>

              {/* ==================== Voice Config ==================== */}
              <div style={styles.section}>
                <div style={styles.sectionTitle}>
                  <Volume2 size={14} style={{ marginRight: 4 }} />
                  音色配置
                </div>

                {/* Mode Toggle */}
                <div style={styles.toggleRow}>
                  <button
                    style={{
                      ...styles.toggleBtn,
                      ...(editDraft.voiceConfig?.mode === "design"
                        ? styles.toggleActive
                        : {}),
                    }}
                    onClick={() => patchVoice({ mode: "design" })}
                  >
                    文字描述生成
                  </button>
                  <button
                    style={{
                      ...styles.toggleBtn,
                      ...(editDraft.voiceConfig?.mode === "clone"
                        ? styles.toggleActive
                        : {}),
                    }}
                    onClick={() => patchVoice({ mode: "clone" })}
                  >
                    参考音频克隆
                  </button>
                </div>

                {/* Design Mode */}
                {editDraft.voiceConfig?.mode === "design" && (
                  <>
                    <div style={styles.field}>
                      <label style={styles.label}>音色描述</label>
                      <div style={styles.textareaWithBtn}>
                        <textarea
                          style={{ ...styles.textarea, flex: 1 }}
                          rows={3}
                          value={
                            editDraft.voiceConfig?.voiceDescription ?? ""
                          }
                          onChange={(e) =>
                            patchVoice({ voiceDescription: e.target.value })
                          }
                          placeholder="描述期望的音色特征，如：温柔年轻的女声，语速适中，带有轻微的南方口音..."
                        />
                        <button
                          style={{
                            ...styles.iconBtn,
                            ...(voiceOptimizing ? styles.btnDisabled : {}),
                          }}
                          disabled={voiceOptimizing}
                          onClick={handleOptimizeVoice}
                          title="AI 优化音色描述"
                        >
                          {voiceOptimizing ? (
                            <Loader2 size={14} className="spin" />
                          ) : (
                            <Sparkles size={14} />
                          )}
                        </button>
                      </div>
                    </div>
                    <div style={styles.field}>
                      <label style={styles.label}>默认说话风格</label>
                      <input
                        style={styles.input}
                        value={editDraft.voiceConfig?.defaultStyle ?? ""}
                        onChange={(e) =>
                          patchVoice({ defaultStyle: e.target.value })
                        }
                        placeholder="如：温柔、沉稳、激昂"
                      />
                    </div>
                  </>
                )}

                {/* Clone Mode */}
                {editDraft.voiceConfig?.mode === "clone" && (
                  <div style={styles.field}>
                    <label style={styles.label}>参考音频</label>
                    <div style={styles.audioRow}>
                      {editDraft.voiceConfig?.referenceAudio ? (
                        <>
                          <span style={styles.audioFileName}>
                            {editDraft.voiceConfig.referenceAudioFileName ??
                              "已上传音频"}
                          </span>
                          <button
                            style={styles.smallBtn}
                            onClick={() =>
                              editDraft.voiceConfig?.referenceAudio &&
                              playAudio(
                                editDraft.voiceConfig.referenceAudio,
                                "ref"
                              )
                            }
                          >
                            {audioPlaying === "ref" ? (
                              <Loader2 size={13} className="spin" />
                            ) : (
                              <Play size={13} />
                            )}
                            试听
                          </button>
                          <button
                            style={styles.smallBtn}
                            onClick={() =>
                              patchVoice({
                                referenceAudio: undefined,
                                referenceAudioFileName: undefined,
                                referenceAudioMimeType: undefined,
                              })
                            }
                          >
                            <Trash2 size={13} />
                            移除
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            style={styles.smallBtn}
                            onClick={() => fileInputRef.current?.click()}
                          >
                            <Upload size={13} />
                            上传音频
                          </button>
                          <button
                            style={styles.smallBtn}
                            onClick={handleRecordAudio}
                          >
                            <Mic2 size={13} />
                            录制音频
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* Default Tags (both modes) */}
                <div style={styles.field}>
                  <label style={styles.label}>默认标签（逗号分隔）</label>
                  <input
                    style={styles.input}
                    value={
                      editDraft.voiceConfig?.defaultTags?.join(", ") ?? ""
                    }
                    onChange={(e) => {
                      const tags = e.target.value
                        .split(/[,，]/)
                        .map((t) => t.trim())
                        .filter(Boolean);
                      patchVoice({ defaultTags: tags });
                    }}
                    placeholder="如：温柔, 年轻, 女声"
                  />
                </div>

                {/* Generate Sample */}
                <div style={styles.sampleRow}>
                  <button
                    style={{
                      ...styles.primaryBtn,
                      ...(voiceGenerating || !apiKey
                        ? styles.btnDisabled
                        : {}),
                    }}
                    disabled={voiceGenerating || !apiKey}
                    onClick={handleGenerateSample}
                  >
                    {voiceGenerating ? (
                      <>
                        <Loader2 size={14} className="spin" />
                        生成中...
                      </>
                    ) : (
                      <>
                        <Volume2 size={14} />
                        生成试听样本
                      </>
                    )}
                  </button>

                  {/* Voice Sample Player */}
                  {editDraft.voiceConfig?.voiceSample && (
                    <button
                      style={styles.samplePlayBtn}
                      onClick={() =>
                        editDraft.voiceConfig?.voiceSample &&
                        playAudio(
                          editDraft.voiceConfig.voiceSample,
                          "sample"
                        )
                      }
                    >
                      {audioPlaying === "sample" ? (
                        <Loader2 size={14} className="spin" />
                      ) : (
                        <Play size={14} />
                      )}
                      播放试听
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div style={styles.modalFooter}>
              <button style={styles.cancelBtn} onClick={cancelEdit}>
                取消
              </button>
              <button style={styles.saveBtn} onClick={saveEdit}>
                保存
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Relationship Diagram */}
      {showRelationDiagram && (
        <RelationshipDiagram
          characters={characters}
          onClose={() => setShowRelationDiagram(false)}
        />
      )}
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

  // ---- Header ----
  header: {
    display: "flex",
    flexDirection: "column",
    gap: 6,
  },
  headerRow: {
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
  count: {
    marginLeft: "auto",
    color: "#7a7360",
    fontSize: 13,
  },
  hint: {
    margin: 0,
    color: "#7a7360",
    fontSize: 13,
    lineHeight: 1.5,
  },

  // ---- Actions ----
  actions: {
    display: "flex",
    gap: 10,
    flexWrap: "wrap",
  },
  primaryBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "9px 18px",
    border: "none",
    borderRadius: 6,
    background:
      "linear-gradient(135deg, rgba(197, 164, 93, 0.96), rgba(122, 88, 33, 0.96))",
    color: "#080807",
    fontSize: 13,
    fontWeight: 700,
    cursor: "pointer",
    transition: "opacity 160ms ease",
    minHeight: 34,
  },
  secondaryBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "9px 18px",
    border: "1px solid rgba(197, 164, 93, 0.35)",
    borderRadius: 6,
    background: "rgba(197, 164, 93, 0.08)",
    color: "#c5a45d",
    fontSize: 13,
    fontWeight: 600,
    cursor: "pointer",
    transition: "background 160ms ease",
    minHeight: 34,
  },
  btnDisabled: {
    opacity: 0.45,
    cursor: "not-allowed",
  },
  iconBtn: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: 32,
    height: 32,
    border: "1px solid rgba(197, 164, 93, 0.3)",
    borderRadius: 5,
    background: "rgba(197, 164, 93, 0.1)",
    color: "#c5a45d",
    cursor: "pointer",
    flexShrink: 0,
    transition: "background 160ms ease",
  },

  // ---- Error ----
  error: {
    padding: "8px 12px",
    borderRadius: 6,
    background: "rgba(224, 112, 96, 0.12)",
    border: "1px solid rgba(224, 112, 96, 0.3)",
    color: "#ffb5a9",
    fontSize: 13,
  },

  // ---- Empty State ----
  empty: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    padding: 48,
    color: "#7a7360",
    fontSize: 14,
    borderRadius: 8,
    border: "1px dashed rgba(197, 164, 93, 0.2)",
    background: "rgba(9, 9, 8, 0.4)",
  },

  // ---- Grid ----
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))",
    gap: 12,
  },

  // ---- Card ----
  card: {
    display: "flex",
    flexDirection: "column",
    gap: 6,
    padding: 14,
    background: "rgba(9, 9, 8, 0.76)",
    border: "1px solid rgba(197, 164, 93, 0.22)",
    borderRadius: 8,
    cursor: "pointer",
    transition: "border-color 160ms ease, background 160ms ease",
  },
  cardHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
  },
  cardName: {
    color: "#f2ead5",
    fontSize: 15,
    fontWeight: 600,
  },
  deleteBtn: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: 26,
    height: 26,
    border: "none",
    borderRadius: 4,
    background: "transparent",
    color: "#7a7360",
    cursor: "pointer",
    transition: "color 160ms ease, background 160ms ease",
  },
  cardRole: {
    display: "inline-block",
    alignSelf: "flex-start",
    padding: "2px 8px",
    borderRadius: 3,
    background: "rgba(197, 164, 93, 0.12)",
    color: "#c5a45d",
    fontSize: 11,
    fontWeight: 600,
  },
  cardMeta: {
    display: "flex",
    gap: 4,
    color: "#7a7360",
    fontSize: 12,
  },
  cardPreview: {
    color: "rgba(236, 230, 210, 0.55)",
    fontSize: 12,
    lineHeight: 1.5,
    marginTop: 2,
  },
  cardVoiceTag: {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    marginTop: 4,
    padding: "2px 7px",
    borderRadius: 3,
    background: "rgba(100, 180, 120, 0.12)",
    color: "#7cc98a",
    fontSize: 11,
    alignSelf: "flex-start",
  },

  // ---- Modal Overlay ----
  overlay: {
    position: "fixed",
    inset: 0,
    zIndex: 1000,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "rgba(0, 0, 0, 0.7)",
    backdropFilter: "blur(4px)",
  },
  modal: {
    display: "flex",
    flexDirection: "column",
    width: "90vw",
    maxWidth: 680,
    maxHeight: "90vh",
    background: "#0d0d0b",
    border: "1px solid rgba(197, 164, 93, 0.35)",
    borderRadius: 10,
    overflow: "hidden",
  },
  modalHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "14px 20px",
    borderBottom: "1px solid rgba(197, 164, 93, 0.15)",
    background: "rgba(197, 164, 93, 0.04)",
  },
  modalTitle: {
    margin: 0,
    color: "#c5a45d",
    fontSize: 16,
    fontWeight: 700,
  },
  closeBtn: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: 30,
    height: 30,
    border: "none",
    borderRadius: 5,
    background: "transparent",
    color: "#7a7360",
    cursor: "pointer",
    transition: "color 160ms ease",
  },

  // ---- Modal Body ----
  modalBody: {
    flex: 1,
    overflowY: "auto",
    padding: "18px 20px",
    display: "flex",
    flexDirection: "column",
    gap: 18,
  },

  // ---- Sections ----
  section: {
    display: "flex",
    flexDirection: "column",
    gap: 10,
  },
  sectionTitle: {
    display: "flex",
    alignItems: "center",
    color: "#c5a45d",
    fontSize: 13,
    fontWeight: 700,
    paddingBottom: 4,
    borderBottom: "1px solid rgba(197, 164, 93, 0.12)",
  },

  // ---- Fields ----
  field: {
    display: "flex",
    flexDirection: "column",
    gap: 4,
    flex: 1,
  },
  fieldRow: {
    display: "flex",
    gap: 10,
    flexWrap: "wrap",
  },
  label: {
    color: "rgba(236, 230, 210, 0.65)",
    fontSize: 12,
    fontWeight: 600,
  },
  input: {
    width: "100%",
    padding: "7px 10px",
    border: "1px solid rgba(197, 164, 93, 0.22)",
    borderRadius: 5,
    background: "rgba(9, 9, 8, 0.76)",
    color: "#f2ead5",
    fontSize: 13,
    fontFamily: "inherit",
    outline: "none",
    boxSizing: "border-box",
    transition: "border-color 160ms ease",
  },
  select: {
    width: "100%",
    padding: "7px 10px",
    border: "1px solid rgba(197, 164, 93, 0.22)",
    borderRadius: 5,
    background: "rgba(9, 9, 8, 0.76)",
    color: "#f2ead5",
    fontSize: 13,
    fontFamily: "inherit",
    outline: "none",
    boxSizing: "border-box",
    appearance: "none" as const,
    cursor: "pointer",
  },
  textarea: {
    width: "100%",
    padding: "7px 10px",
    border: "1px solid rgba(197, 164, 93, 0.22)",
    borderRadius: 5,
    background: "rgba(9, 9, 8, 0.76)",
    color: "#f2ead5",
    fontSize: 13,
    lineHeight: 1.6,
    resize: "vertical" as const,
    fontFamily: "inherit",
    outline: "none",
    boxSizing: "border-box",
    transition: "border-color 160ms ease",
  },

  // ---- Voice Config ----
  toggleRow: {
    display: "flex",
    gap: 0,
    borderRadius: 6,
    overflow: "hidden",
    border: "1px solid rgba(197, 164, 93, 0.22)",
    alignSelf: "flex-start",
  },
  toggleBtn: {
    padding: "7px 16px",
    border: "none",
    background: "rgba(9, 9, 8, 0.76)",
    color: "#7a7360",
    fontSize: 12,
    fontWeight: 600,
    cursor: "pointer",
    transition: "all 160ms ease",
  },
  toggleActive: {
    background: "rgba(197, 164, 93, 0.18)",
    color: "#c5a45d",
  },
  textareaWithBtn: {
    display: "flex",
    gap: 8,
    alignItems: "flex-start",
  },
  audioRow: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  audioFileName: {
    color: "#f2ead5",
    fontSize: 13,
    maxWidth: 200,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
  },
  smallBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    padding: "5px 12px",
    border: "1px solid rgba(197, 164, 93, 0.25)",
    borderRadius: 5,
    background: "rgba(197, 164, 93, 0.08)",
    color: "#c5a45d",
    fontSize: 12,
    fontWeight: 500,
    cursor: "pointer",
    transition: "background 160ms ease",
  },
  sampleRow: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    flexWrap: "wrap",
  },
  samplePlayBtn: {
    display: "inline-flex",
    alignItems: "center",
    gap: 5,
    padding: "7px 14px",
    border: "1px solid rgba(100, 180, 120, 0.3)",
    borderRadius: 5,
    background: "rgba(100, 180, 120, 0.08)",
    color: "#7cc98a",
    fontSize: 12,
    fontWeight: 500,
    cursor: "pointer",
    transition: "background 160ms ease",
  },

  // ---- Modal Footer ----
  modalFooter: {
    display: "flex",
    justifyContent: "flex-end",
    gap: 10,
    padding: "12px 20px",
    borderTop: "1px solid rgba(197, 164, 93, 0.15)",
    background: "rgba(197, 164, 93, 0.04)",
  },
  cancelBtn: {
    padding: "8px 18px",
    border: "1px solid rgba(197, 164, 93, 0.22)",
    borderRadius: 6,
    background: "transparent",
    color: "#7a7360",
    fontSize: 13,
    fontWeight: 600,
    cursor: "pointer",
    transition: "border-color 160ms ease",
  },
  saveBtn: {
    padding: "8px 24px",
    border: "none",
    borderRadius: 6,
    background:
      "linear-gradient(135deg, rgba(197, 164, 93, 0.96), rgba(122, 88, 33, 0.96))",
    color: "#080807",
    fontSize: 13,
    fontWeight: 700,
    cursor: "pointer",
    transition: "opacity 160ms ease",
  },
};
