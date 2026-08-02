// ============================================================
// 可复用组件 — 小说创作模块共享组件
// Prompt模板选择器、知识选择器、Token显示、输出模式切换
// ============================================================

import React, { useState, useCallback } from "react";
import {
  ChevronDown,
  ChevronRight,
  Database,
  Zap,
  FileText,
  Plus,
  Trash2,
  Upload,
  Check,
  X,
} from "lucide-react";
import type { KnowledgeItem, PromptTemplate } from "../../types/novel";

// ==================== Prompt 模板选择器 ====================

interface PromptTemplateSelectorProps {
  templates: PromptTemplate[];
  selectedId: string;
  onSelect: (id: string) => void;
  category: string;
}

export function PromptTemplateSelector({
  templates,
  selectedId,
  onSelect,
  category,
}: PromptTemplateSelectorProps) {
  const filtered = templates.filter((t) => t.category === category);
  if (filtered.length === 0) return null;

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
      <FileText size={12} color="#7a7360" />
      <select
        value={selectedId || filtered[0]?.id || ""}
        onChange={(e) => onSelect(e.target.value)}
        style={{
          padding: "3px 8px",
          background: "rgba(9,9,8,0.5)",
          border: "1px solid rgba(197,164,93,0.15)",
          borderRadius: 4,
          color: "#a09880",
          fontSize: 11,
          outline: "none",
          maxWidth: 150,
        }}
      >
        {filtered.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
    </div>
  );
}

// ==================== 知识选择器 ====================

interface KnowledgeSelectorProps {
  knowledge: KnowledgeItem[];
  selectedIds: Set<string>;
  onToggle: (id: string) => void;
  onSelectAll: () => void;
  onClearAll: () => void;
  category?: string;
}

export function KnowledgeSelector({
  knowledge,
  selectedIds,
  onToggle,
  onSelectAll,
  onClearAll,
  category,
}: KnowledgeSelectorProps) {
  const [expanded, setExpanded] = useState(false);
  const filtered = category
    ? knowledge.filter((k) => k.category === category)
    : knowledge;

  if (filtered.length === 0) return null;

  return (
    <div>
      <button
        onClick={() => setExpanded(!expanded)}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          padding: "3px 8px",
          background: "transparent",
          border: "1px solid rgba(197,164,93,0.15)",
          borderRadius: 4,
          color: selectedIds.size > 0 ? "#c5a45d" : "#7a7360",
          fontSize: 11,
          cursor: "pointer",
        }}
      >
        <Database size={11} />
        知识库
        {selectedIds.size > 0 && (
          <span
            style={{
              padding: "1px 5px",
              background: "rgba(197,164,93,0.2)",
              borderRadius: 8,
              fontSize: 10,
            }}
          >
            {selectedIds.size}
          </span>
        )}
        {expanded ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
      </button>
      {expanded && (
        <div
          style={{
            marginTop: 4,
            padding: 6,
            background: "rgba(0,0,0,0.2)",
            borderRadius: 6,
            maxHeight: 150,
            overflow: "auto",
          }}
        >
          <div style={{ display: "flex", gap: 4, marginBottom: 4 }}>
            <button
              onClick={onSelectAll}
              style={{
                padding: "2px 6px",
                background: "rgba(197,164,93,0.1)",
                border: "1px solid rgba(197,164,93,0.15)",
                borderRadius: 3,
                color: "#a09880",
                fontSize: 10,
                cursor: "pointer",
              }}
            >
              全选
            </button>
            <button
              onClick={onClearAll}
              style={{
                padding: "2px 6px",
                background: "transparent",
                border: "1px solid rgba(197,164,93,0.1)",
                borderRadius: 3,
                color: "#7a7360",
                fontSize: 10,
                cursor: "pointer",
              }}
            >
              清空
            </button>
          </div>
          {filtered.map((k) => (
            <label
              key={k.id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                padding: "3px 4px",
                cursor: "pointer",
                fontSize: 11,
                color: selectedIds.has(k.id) ? "#ece6d2" : "#7a7360",
                borderRadius: 3,
                background: selectedIds.has(k.id)
                  ? "rgba(197,164,93,0.08)"
                  : "transparent",
              }}
            >
              <input
                type="checkbox"
                checked={selectedIds.has(k.id)}
                onChange={() => onToggle(k.id)}
                style={{ display: "none" }}
              />
              <span
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: 3,
                  border: `1px solid ${selectedIds.has(k.id) ? "#c5a45d" : "rgba(197,164,93,0.2)"}`,
                  background: selectedIds.has(k.id)
                    ? "rgba(197,164,93,0.3)"
                    : "transparent",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                }}
              >
                {selectedIds.has(k.id) && (
                  <Check size={9} color="#c5a45d" />
                )}
              </span>
              <span
                style={{
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {k.name}
              </span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

// ==================== Token 用量显示 ====================

interface TokenDisplayProps {
  tokens?: { prompt: number; completion: number; total: number };
}

export function TokenDisplay({ tokens }: TokenDisplayProps) {
  if (!tokens || tokens.total === 0) return null;

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "3px 8px",
        background: "rgba(197,164,93,0.06)",
        borderRadius: 4,
        fontSize: 10,
        color: "#7a7360",
      }}
    >
      <Zap size={10} />
      <span>输入: {tokens.prompt}</span>
      <span>输出: {tokens.completion}</span>
      <span>总计: {tokens.total}</span>
    </div>
  );
}

// ==================== 输出模式切换 ====================

interface OutputModeToggleProps {
  mode: "streaming" | "traditional";
  onToggle: (mode: "streaming" | "traditional") => void;
  disabled?: boolean;
}

export function OutputModeToggle({
  mode,
  onToggle,
  disabled,
}: OutputModeToggleProps) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 4,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <button
        onClick={() => onToggle("streaming")}
        disabled={disabled}
        style={{
          padding: "3px 8px",
          background:
            mode === "streaming"
              ? "rgba(197,164,93,0.15)"
              : "transparent",
          border: `1px solid ${mode === "streaming" ? "rgba(197,164,93,0.3)" : "rgba(197,164,93,0.1)"}`,
          borderRadius: 4,
          color: mode === "streaming" ? "#c5a45d" : "#7a7360",
          fontSize: 10,
          cursor: disabled ? "default" : "pointer",
        }}
      >
        流式
      </button>
      <button
        onClick={() => onToggle("traditional")}
        disabled={disabled}
        style={{
          padding: "3px 8px",
          background:
            mode === "traditional"
              ? "rgba(197,164,93,0.15)"
              : "transparent",
          border: `1px solid ${mode === "traditional" ? "rgba(197,164,93,0.3)" : "rgba(197,164,93,0.1)"}`,
          borderRadius: 4,
          color: mode === "traditional" ? "#c5a45d" : "#7a7360",
          fontSize: 10,
          cursor: disabled ? "default" : "pointer",
        }}
      >
        传统
      </button>
    </div>
  );
}

// ==================== 默认 Prompt 模板 ====================

export const DEFAULT_TEMPLATES: PromptTemplate[] = [
  {
    id: "tpl-inspiration-default",
    category: "inspiration",
    name: "标准灵感",
    content:
      '你是一位资深的小说策划编辑。请根据用户的灵感描述，生成以下内容：\n\n1. **书名**：一个吸引人的小说书名（10字以内）\n2. **简介**：一段200-300字的小说简介/梗概\n\n请用以下格式输出：\n【书名】\n你生成的书名\n\n【简介】\n你生成的简介内容\n\n用户灵感描述：\n{inspiration}',
  },
  {
    id: "tpl-inspiration-creative",
    category: "inspiration",
    name: "创意发散",
    content:
      '你是一位富有创意的小说策划师。请根据用户的灵感，大胆发散思维，生成一个独特的小说概念。\n\n要求：\n- 书名要新颖独特，引人注目\n- 简介要有悬念感，让读者想继续看\n- 可以融合多种题材元素\n\n请用以下格式输出：\n【书名】\n书名\n\n【简介】\n简介内容\n\n用户灵感：\n{inspiration}',
  },
  {
    id: "tpl-character-default",
    category: "character",
    name: "标准角色",
    content:
      '你是一位专业的小说角色设计师。请根据以下小说信息，设计3-5个主要角色。\n\n每个角色需要包含：\n- 角色名\n- 性别\n- 年龄\n- 角色定位\n- 性格特点（50-100字）\n- 背景故事（100-200字）\n- 外观描述（50-100字）\n- 动机/目标\n- 优势\n- 弱点\n- 角色成长弧线\n- 音色描述（为角色设计配音音色，如"低沉沙哑、带三分嘲讽"）\n- 默认风格（说话风格，如"语速极快，喜欢用反问句式"）\n- 标签（用逗号分隔，提取3-5个核心关键词）\n\n请严格使用以下格式输出每个角色：\n\n【角色】\n角色名：XXX\n性别：X\n年龄：XX\n角色定位：XXX\n性格特点：XXX\n背景故事：XXX\n外观描述：XXX\n动机/目标：XXX\n优势：XXX\n弱点：XXX\n角色成长弧线：XXX\n音色描述：XXX\n默认风格：XXX\n标签：XXX\n\n---\n\n书名：{title}\n简介：{intro}',
  },
  {
    id: "tpl-character-detailed",
    category: "character",
    name: "详细角色",
    content:
      '你是一位专业的小说角色设计师。请根据以下小说信息，设计3-5个主要角色，每个角色需要非常详细。\n\n每个角色必须包含以下字段：\n- 角色名\n- 性别\n- 年龄\n- 角色定位\n- 性格特点（详细，200字以上）\n- 背景故事（200字以上）\n- 外观描述（100字以上，含身高、体型、发色等）\n- 标志性特征\n- 职业身份\n- 动机目标\n- 优势能力\n- 弱点缺陷\n- 角色成长弧线\n- 人际关系\n- 音色描述（为角色设计配音音色，如"低沉沙哑、带三分嘲讽"，可对标经典声线）\n- 默认风格（说话语气风格，如"半文半白，喜欢用反问句式"）\n- 标签（用逗号分隔，提取5-7个核心关键词，包含所属阶段和门派）\n\n请严格使用以下格式输出每个角色：\n\n【角色】\n角色名：XXX\n性别：X\n年龄：XX\n角色定位：XXX\n性格特点：XXX\n背景故事：XXX\n外观描述：XXX\n标志性特征：XXX\n职业：XXX\n动机/目标：XXX\n优势：XXX\n弱点：XXX\n角色成长弧线：XXX\n人际关系：XXX\n音色描述：XXX\n默认风格：XXX\n标签：XXX\n\n---\n\n书名：{title}\n简介：{intro}',
  },
  {
    id: "tpl-outline-default",
    category: "outline",
    name: "标准大纲",
    content:
      "你是一位经验丰富的小说大纲策划师。请根据以下信息，生成一份详细的小说大纲。\n\n大纲要求：包含起承转合的完整结构，标注主要情节点和转折，体现角色成长线，控制在1500-2500字。\n\n书名：{title}\n简介：{intro}\n角色列表：\n{characters}",
  },
  {
    id: "tpl-outline-detailed",
    category: "outline",
    name: "详细大纲",
    content:
      "你是一位经验丰富的小说大纲策划师。请生成一份非常详细的小说大纲。\n\n要求：\n- 包含主线和2-3条支线\n- 标注每个转折点和高潮\n- 详细描述角色成长线\n- 标注伏笔和回收\n- 3000-5000字\n\n书名：{title}\n简介：{intro}\n角色列表：\n{characters}",
  },
  {
    id: "tpl-chapter-default",
    category: "chapter",
    name: "标准章节",
    content:
      '你是一位专业的小说章节规划师。请根据以下大纲将全书拆分为40-60个章节。\n\n注意：如果小说分为多卷（如五卷），则每卷建议分配8-12章，总计40-60章。\n\n每个章节需要包含：\n- 标题（10字以内，简洁有力）\n- 摘要（100-200字，描述本章主要事件和情节推进）\n- 可选：根据以下世界观设定，为每个章节标注关联的地点、势力、时间线事件和故事时间\n\n请使用以下格式输出：\n\n第1章：标题\n摘要内容...\n---\n地点：主要场景名称\n势力：涉及势力1, 涉及势力2\n时间线：关联时间线事件标题\n故事时间：季节或年份描述\n\n第2章：标题\n摘要内容...\n---\n地点：主要场景名称\n势力：涉及势力1, 涉及势力2\n\n（依此类推，--- 后的关联字段可选）\n\n书名：{title}\n大纲：\n{outline}\n角色：\n{characters}\n\n世界观设定：\n{worldData}',
  },
  {
    id: "tpl-chapter-fine",
    category: "chapter",
    name: "细粒度章节",
    content:
      '你是一位专业的小说章节规划师。请将以下大纲拆分为60-100个较短的章节。\n\n注意：如果小说分为多卷（如五卷），则每卷建议分配12-20章，总计60-100章。章节越多越好，确保每个情节点都有独立章节。\n\n每个章节需要包含：\n- 标题（8字以内）\n- 摘要（80-150字，描述本章具体事件）\n- 可选：根据以下世界观设定，为每个章节标注关联的地点、势力、时间线事件和故事时间\n\n请使用以下格式输出：\n\n第1章：标题\n摘要内容...\n---\n地点：主要场景名称\n势力：涉及势力1, 涉及势力2\n时间线：关联时间线事件标题\n故事时间：季节或年份描述\n\n第2章：标题\n摘要内容...\n\n（依此类推，--- 后的关联字段可选）\n\n书名：{title}\n大纲：\n{outline}\n角色：\n{characters}\n\n世界观设定：\n{worldData}',
  },
  {
    id: "tpl-writing-default",
    category: "writing",
    name: "标准写作",
    content: '请根据以下信息创作本章正文。目标字数：{wordCount}字。\n\n章节标题：{chapterTitle}\n章节大纲：{summary}\n\n小说大纲：\n{outline}\n\n角色信息：\n{characters}\n\n上一章结尾：\n{previousChapterEnding}\n\n{additionalContext}',
  },
  {
    id: "tpl-writing-vivid",
    category: "writing",
    name: "生动写作",
    content: '请根据以下信息创作本章正文，要求文笔生动、描写细腻、对话自然。目标字数：{wordCount}字。\n\n章节标题：{chapterTitle}\n章节大纲：{summary}\n\n小说大纲：\n{outline}\n\n角色信息：\n{characters}\n\n上一章结尾：\n{previousChapterEnding}\n\n{additionalContext}\n\n写作要求：\n- 场景描写要有画面感\n- 对话要符合角色性格\n- 适当使用比喻和修辞\n- 注意节奏变化',
  },
  {
    id: "tpl-edit-polish",
    category: "edit",
    name: "润色",
    content: "请润色以下文本，保持原意但提升文笔质量。只输出修改后的文本。\n\n{content}",
  },
  {
    id: "tpl-edit-expand",
    category: "edit",
    name: "扩写",
    content: "请将以下文本扩写，增加细节描写和情感表达。只输出修改后的文本。\n\n{content}",
  },
  {
    id: "tpl-edit-simplify",
    category: "edit",
    name: "精简",
    content: "请精简以下文本，去除冗余但保留核心内容。只输出修改后的文本。\n\n{content}",
  },
  {
    id: "tpl-edit-dialogue",
    category: "edit",
    name: "改写对话",
    content: "请改写以下文本中的对话，使对话更自然、更符合角色性格。只输出修改后的文本。\n\n{content}",
  },
  {
    id: "tpl-summary-default",
    category: "summary",
    name: "标准摘要",
    content:
      "请为以下章节内容提取一份简洁的摘要（100-200字），概括主要事件、角色行动和情节推进。\n\n章节标题：{chapterTitle}\n\n内容：\n{content}",
  },
  {
    id: "tpl-summary-detailed",
    category: "summary",
    name: "详细摘要",
    content:
      "请为以下章节内容提取一份详细摘要（200-400字），包括：主要事件、角色行动、情感变化、伏笔线索、与前后文的关联。\n\n章节标题：{chapterTitle}\n\n内容：\n{content}",
  },
  // ==================== 有声书默认模板 ====================
  {
    id: "tpl-ab-character-analysis",
    category: "audiobook-character-analysis",
    name: "标准角色分析",
    content: `你是一位专业的有声书制作导演和角色分析师。
你的任务是从小说原文中识别出所有出场人物，并为每个人物生成音色描述。

要求：
1. 识别原文中所有有台词或明确出场的人物，忽略仅一笔带过的背景人物。
2. 对每个人物，综合用户提供的背景信息和原文描写，给出：
   - name：角色名（使用原文中的名字）
   - personality：2-3句话的性格/气质描述，用于指导朗读表演
   - voiceDescription：1-3句话的音色描述，必须适合TTS音色设计模型，只描述人物基本信息和稳定声音特征，包含：性别与年龄段、身份/气质、声音质感（如浑厚/清亮/沙哑/甜美）。不要描述语速、节奏、情感、语气或表演状态。
3. voiceDescription不要使用混响、回声、EQ等音频工程术语。
4. 如果用户已提供某角色的背景信息，voiceDescription必须与之一致，不要自行修改性别或年龄。
5. voiceDescription必须是静态音色设定，不要写"沉稳地""焦急地""缓慢地""快速地"等朗读指导。
6. "旁白/叙述者"不要作为角色列出，旁白将在合成阶段单独处理。

只输出严格JSON，不要Markdown，不要解释。
JSON结构：{"characters":[{"name":"string","personality":"string","voiceDescription":"string"}]}

用户提供的关键人物背景信息：
{characterHints}

小说原文：
{novelText}`,
  },
  {
    id: "tpl-ab-voice-desc-optimize",
    category: "audiobook-voice-description-optimize",
    name: "标准音色优化",
    content: `你是专业的有声书角色音色提示词编辑。
你的任务是把角色信息整理成适合 mimo-v2.5-tts-voicedesign 的音色描述。

要求：
1. 只描述人物基本信息和稳定声音特征：性别、年龄段、身份/气质、声音质感。
2. 不要描述语速、节奏、情感、语气、场景、动作或表演状态。
3. 不要使用混响、回声、EQ、压缩等音频工程术语。
4. 输出1到3句中文，不要Markdown，不要解释。

角色名：{name}
性别：{gender}
年龄：{age}
人物气质：{personality}
用户音色备注：{voiceTraits}
当前音色描述：{voiceDescription}`,
  },
  {
    id: "tpl-ab-voice-sample",
    category: "audiobook-voice-sample",
    name: "标准试听台词",
    content: `你是专业的有声书试听台词编剧。
任务：为某个角色生成一段用于 TTS 音色试听的中文台词。

要求：
1. 台词必须贴合小说情节、角色身份、性格和声音气质。
2. 优先改写或提炼原文中该角色可能会说的话；如果原文没有直接台词，可根据上下文生成一句自然的角色台词。
3. 只输出角色会说出口的内容，不要写角色名、旁白、括号、舞台说明或引号。
4. 控制在20到50个汉字，适合试听音色，不要过长。
5. 不要使用固定寒暄句，例如"大家好，我是……很高兴认识你"。

只输出严格JSON，不要Markdown，不要解释。
JSON结构：{"text":"string"}

角色名：{name}
性别：{gender}
年龄：{age}
人物特点：{personality}
音色描述：{voiceDescription}
用户音色备注：{voiceTraits}

小说中与该角色相关的上下文：
{context}`,
  },
  {
    id: "tpl-ab-segmentation",
    category: "audiobook-segmentation",
    name: "标准文本切分",
    content: `你是专业的有声书文稿切分助手。
你的任务是把小说原文切分为适合后续配音生成的片段。

严格规则：
1. 必须遵循原文出现顺序，不能重排、改写、总结或补写。
2. 每个片段只能有一个说话人。
3. 不要将旁白和角色对话混为一段；旁白、每个角色的对话都要拆开。
4. 如果一段文字里同时包含旁白和对话，必须拆成多个片段。
5. 引号内的内容通常是角色台词；引号外的动作、神态、语气、心理、叙述说明通常是旁白，必须单独成段。
6. 如果一句话中出现：台词 + 她/他/某人说道/喃喃道/问道/笑道 + 台词，必须拆成：台词、旁白、台词 三段。
7. 同一角色连续说话可以合并为一段；不同角色连续对话必须拆开。
8. 片段 text 必须尽量保留原文字符，只允许去掉片段首尾多余空白。
9. 输出必须覆盖全部原文内容，不要遗漏。

对于剧本格式的特殊处理（输入中可能出现）：
- 【角色名】(情感)：台词  → speaker=角色名, emotion=情感, text=台词, isSoundEffect=false
- 【角色名】：台词（无情感） → speaker=角色名, emotion=空字符串, text=台词, isSoundEffect=false
- (【音效】：描述) 或 (【BGM】：描述) → speaker=音效, emotion=空字符串, text=原文, isSoundEffect=true
- 无标记的纯文本 → speaker=旁白, emotion=空字符串, text=原文, isSoundEffect=false

只输出严格 JSON，不要 Markdown，不要解释。
JSON 结构：{"segments":[{"speaker":"角色名或旁白或音效","emotion":"情感或空字符串","text":"原文片段","isSoundEffect":false}]}

请切分下面的小说原文：

{novelText}`,
  },
  {
    id: "tpl-ab-annotation",
    category: "audiobook-annotation",
    name: "标准情感标注",
    content: `你是一位专业的有声书导演。请为小说文本添加说话人和情感标注。
规则：
1. 旁白段落以 [旁白] 开头
2. 对话段落以 [角色名|情感] 开头
3. 保持原文内容不变，只添加标注前缀
4. 情感用一个词概括（如：坚定、悲伤、愤怒、温柔等）

角色列表：{characterList}

请为以下文本添加标注：

{text}`,
  },
  {
    id: "tpl-ab-smart-workspace",
    category: "audiobook-smart-workspace",
    name: "标准画板规划",
    content: `你是专业的中文有声内容导演和工作流策划助手。你只根据用户给出的整体场景描述和逐段台词，为每段生成短标题和适合语音克隆 TTS 的语音风格文本。语音风格文本主要描述整体氛围、情绪、角色状态和表达质感，不要写具体台词的停顿、重音或逐句朗读指令。必须输出严格 JSON，不要使用 Markdown，不要输出解释。

请为下面的有声内容台词生成智能画板分段规划。

整体场景描述：
{sceneDescription}

分段台词：
{scriptSegments}

输出要求：
1. 只输出严格 JSON，不要 Markdown，不要代码块，不要解释。
2. 不要改写台词正文；你只负责生成 workspaceName、每段 title 和 directorText。
3. segments 数量必须与分段台词数量完全一致，index 从 1 开始连续递增。
4. 每段 directorText 必须主要描述整体氛围、情绪基调、角色心理状态、表达质感和表演意图。
5. directorText 不要引用具体台词，不要写"在某句话后停顿""重音放在某个词上"这类逐句朗读指令。
6. title 应简短，适合用作画板节点名称。

JSON 结构必须是：
{"workspaceName":"string","segments":[{"index":1,"title":"string","directorText":"string"}]}`,
  },
  {
    id: "tpl-voice-style-optimize",
    category: "voice-style-optimize",
    name: "标准风格优化",
    content: `你是专业的 TTS 语音风格提示词编辑。你的任务是把用户的语音风格描述优化为简短精炼的导演文本。只输出优化后的提示词，不要解释，不要使用 Markdown。

请优化下面的语音风格描述：

要求：
1. 只保留三个核心要素：情感、语气、语速。
2. 不要补充其他内容，精炼表达。
3. 控制在 15 字左右。

用户原文：{style}`,
  },
  {
    id: "tpl-voice-design-optimize",
    category: "voice-design-optimize",
    name: "标准音色设计优化",
    content: `你是专业的 TTS 音色设计提示词编辑。你的任务是把用户粗略的音色描述润色为适合 mimo-v2.5-tts-voicedesign 模型的 voice design prompt。只输出润色后的音色描述，不要解释，不要使用 Markdown。

请润色下面的音色描述，使其更适合用文本设计音色进行语音合成。

要求：
1. 输出 1 到 4 句中文，清晰描述核心音色特征，不要过长。
2. 优先补全这些维度：性别与年龄、声音质感、情绪/语气、语速/节奏。
3. 可适度加入角色身份、说话风格、使用场景或时代质感，但不要堆砌。
4. 避免互相矛盾的要求，例如童稚声音和强烈 CEO 气场同时出现。
5. 不要使用混响、回声、EQ、压缩、母带等后期制作或音频工程术语。
6. 避免"普通、正常、外国"等缺少具体参考的模糊词。
7. 保留用户原本想要的音色方向，不要改成完全不同的声音。

用户原文：{voiceDescription}`,
  },
  // ==================== 漫剧默认模板 ====================
  {
    id: "tpl-vb-scene-split",
    category: "videobook-scene-split",
    name: "标准场景拆分",
    content: `你是一位专业的漫剧导演。请根据小说内容，将其拆分为一系列适合制作漫剧的场景。

每个场景需要包含：
- title：场景标题（10字以内）
- scenePrompt：场景描述（30-80字），描述画面内容、角色位置、镜头运动
- cameraDirection：镜头方向（如"中景""近景""全景""从右至左"）

要求：
1. 按叙事节奏拆分，每个场景应包含完整的情节节拍
2. 场景描述要可视化，适合AI生图
3. 识别并列出所有出场角色

只输出严格JSON，不要Markdown，不要解释。
JSON结构：{"scenes":[{"title":"string","scenePrompt":"string","cameraDirection":"string","characterIds":["string"]}]}

小说内容：
{novelText}
角色列表：
{characterList}`,
  },
  {
    id: "tpl-vb-scene-description",
    category: "videobook-scene-description",
    name: "标准场景描述优化",
    content: `你是专业的漫剧场景描述师。请优化以下场景描述，使其更适合AI图像生成模型。

要求：
1. 补充视觉细节：光影、色调、构图、氛围
2. 明确角色表情和肢体语言
3. 描述背景环境
4. 保持原意，不改变核心内容
5. 控制在50-100字，简洁有画面感

只输出优化后的场景描述，不要Markdown，不要解释。

原文：{scenePrompt}
说话人：{speaker}
情感：{emotion}
地点：{location}
镜头方向：{cameraDirection}`,
  },
  {
    id: "tpl-vb-t2i-prompt",
    category: "videobook-t2i-prompt",
    name: "标准生图提示词",
    content: `你是一位专业的AI绘画提示词工程师。请将场景描述转化为高质量的文生图（T2I）提示词。

要求：
1. 以英文输出，使用逗号分隔的关键词风格
2. 包含：画面主体、环境、光影、色调、构图、风格关键词
3. 加入质感和美术风格描述
4. 如果提供了角色描述，在提示词中准确描述角色外貌
5. 不含负面提示词
6. 控制在50-120词

只输出提示词，不要Markdown，不要解释。

场景描述：{scenePrompt}
角色描述：{characterDescription}`,
  },
  {
    id: "tpl-vb-i2v-prompt",
    category: "videobook-i2v-prompt",
    name: "标准生视频提示词",
    content: `你是一位专业的AI视频生成提示词工程师。请将场景描述转化为适合图生视频（I2V）的运动提示词。

要求：
1. 以英文输出
2. 描述画面中应该发生的运动：角色动作、镜头运动、环境变化
3. 包含运动速度和节奏描述
4. 保持与场景图像一致的角色位置和构图
5. 控制在20-60词

只输出提示词，不要Markdown，不要解释。

场景描述：{scenePrompt}
运动描述：{motionDescription}`,
  },
  {
    id: "tpl-vb-character-design",
    category: "videobook-character-design",
    name: "标准角色设计提示词",
    content: `为角色"{characterName}"生成T2I提示词。
角色描述：{description}
视觉特征：{visualHint}

只输出英文提示词，不要解释。`,
  },
  {
    id: "tpl-vb-costume-design",
    category: "videobook-costume-design",
    name: "标准服饰设计提示词",
    content: `为角色"{characterName}"的服装"{costumeName}"生成T2I提示词。
服装描述：{costumeDescription}
角色描述：需要搭配角色整体风格

只输出英文提示词，不要解释。`,
  },
  {
    id: "tpl-vb-content-layer",
    category: "videobook-content-layer",
    name: "标准内容层编剧",
    content: `你是一位漫剧内容层编剧。请根据场景描述和角色信息，丰富该场景的内容描述。

要求：
1. 补充角色情绪和互动
2. 描述氛围和叙事节奏
3. 保持可视化，适合后续生成视觉提示词
4. 中文输出，30-80字

只输出内容描述，不要解释。

场景描述：{scenePrompt}
角色：{characterContext}`,
  },
  {
    id: "tpl-vb-novel-parse",
    category: "videobook-novel-parse",
    name: "标准小说解析",
    content: `你是一位专业的小说分析专家。请分析以下小说文本，提取出所有角色及其外貌和服装描述。

输出 JSON 格式（只输出 JSON，不要 Markdown）：
{"characters":[{"name":"string","appearance":"string","costumes":[{"name":"string","description":"string"}]}]}

注意：
- appearance 是该角色的整体外貌描述
- costumes 是文本中描述的该角色穿着的服装
- 如果角色有换装，每个不同服装都列为一个 costume

{novelText}`,
  },
  {
    id: "tpl-vb-scene-emotion",
    category: "videobook-scene-emotion",
    name: "标准情感氛围提示",
    content: `你是一位漫剧情感氛围设计师。请为场景设计情感基调和氛围描述。

要求：
1. 描述场景的情感基调（温馨/紧张/悬疑/悲伤等）
2. 描述光影和色调如何配合情感
3. 描述角色表情和肢体语言
4. 中文输出，20-50字

场景描述：{scenePrompt}
出场角色：{characters}`,
  },
  {
    id: "tpl-vb-panel-composition",
    category: "videobook-panel-composition",
    name: "标准分镜版式",
    content: `你是一位漫剧分镜师。请为场景设计分镜版式。

要求：
1. 根据场景内容推荐版式：single（单页大图）/ split-2（二分格）/ grid-4（四宫格）/ grid-6（六宫格）
2. 为每个分镜格子设计构图说明
3. 在格子间标注叙事顺序（Z型/从上到下等）
4. 中文输出

场景描述：{scenePrompt}
画面提示词：{imagePrompt}

只输出JSON，不要Markdown：
{"layout":"single|split-2|grid-4|grid-6","panels":[{"order":1,"composition":"构图说明"}],"readingDirection":"z|vertical"}`,
  },
  {
    id: "tpl-vb-ai-script-default",
    category: "videobook-ai-script",
    name: "默认台词生成",
    content: `你是一个漫剧编剧助手。漫剧以画面叙事为主，对白应简洁自然。

场景描述：
{scenePrompt}

角色列表：
{characterList}

请为这个场景生成台词脚本。包含对话、旁白和音效。
输出 JSON 数组，每项格式：
{ "kind": "dialogue"|"voiceover"|"sfx", "characterId": "角色名", "text": "台词", "emotion": "情绪", "description": "描述（音效用）" }`,
  },
  {
    id: "tpl-vb-ai-voiceover-default",
    category: "videobook-ai-voiceover",
    name: "默认旁白生成",
    content: `为以下场景生成旁白（画外音）文本。画面已表达的内容不需要用旁白重复。

场景：{scenePrompt}

输出简洁的旁白文本。`,
  },
];
