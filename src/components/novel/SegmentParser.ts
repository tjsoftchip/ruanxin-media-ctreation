// ============================================================
// 语段解析器
// 解析带标注的小说文本，生成结构化语段
// ============================================================

import type { NovelSegment, NovelCharacter } from "../../types/novel";

/**
 * 解析带标注的小说文本，生成结构化语段
 * 支持格式：
 *   [旁白] 文本内容
 *   [角色名] "对话内容"
 *   [角色名|情感] "对话内容"
 *   [角色名|情感|风格] "对话内容"
 */
export function parseNovelSegments(
  text: string,
  characters: NovelCharacter[],
  chapterId: string
): NovelSegment[] {
  const lines = text.split("\n").filter((line) => line.trim());
  const segments: NovelSegment[] = [];
  const speakerMap = new Map(characters.map((c) => [c.name, c.id]));

  for (const line of lines) {
    const match = line.match(/^\[([^\]]+)\]\s*(.+)$/);
    if (!match) {
      // 无标记的行视为旁白续段或新旁白段
      if (segments.length > 0 && segments[segments.length - 1].chapterId === chapterId) {
        if (segments[segments.length - 1].type === "narration") {
          segments[segments.length - 1].text += "\n" + line;
        } else {
          // 对话段落后的无标记行 → 创建新旁白段
          segments.push({
            id: `seg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            type: "narration",
            speaker: "旁白",
            text: line,
            chapterId,
            order: segments.length,
          });
        }
      }
      continue;
    }

    const [, tag, content] = match;
    const parts = tag.split("|");
    const speaker = parts[0].trim();
    const emotion = parts[1]?.trim();
    const style = parts[2]?.trim();

    const isNarration = speaker === "旁白" || speaker === "叙述";
    segments.push({
      id: `seg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      type: isNarration ? "narration" : "dialogue",
      speaker: isNarration ? "旁白" : speaker,
      characterId: isNarration ? undefined : speakerMap.get(speaker),
      text: content.replace(/^["""]|["""]$/g, ""),
      emotion,
      style,
      chapterId,
      order: segments.length,
    });
  }

  return segments;
}

/**
 * 为纯文本小说生成标注（调用 LLM）
 */
export async function annotateText(
  text: string,
  characters: NovelCharacter[],
  apiKey: string,
  customPrompt?: string | null
): Promise<string> {
  const characterList = characters.map((c) => `${c.name}（${c.role}）`).join("、");

  let systemContent: string;
  let userContent: string;

  if (customPrompt) {
    // 自定义模板包含完整指令和 {characterList}、{text} 占位符
    systemContent = "保持原文内容不变，只添加标注前缀。旁白以 [旁白] 开头，对话以 [角色名|情感] 开头。";
    userContent = customPrompt
      .replace(/\{characterList\}/g, characterList)
      .replace(/\{text\}/g, text);
  } else {
    systemContent = `你是一位专业的有声书导演。请为小说文本添加说话人和情感标注。
规则：
1. 旁白段落以 [旁白] 开头
2. 对话段落以 [角色名|情感] 开头
3. 保持原文内容不变，只添加标注前缀
4. 情感用一个词概括（如：坚定、悲伤、愤怒、温柔等）

角色列表：${characterList}`;
    userContent = `请为以下文本添加标注：\n\n${text}`;
  }

  const response = await fetch("/api/llm/chat", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
    },
    body: JSON.stringify({
      messages: [
        { role: "system", content: systemContent },
        { role: "user", content: userContent },
      ],
      temperature: 0.3,
    }),
  });

  if (!response.ok) {
    throw new Error(`标注失败：HTTP ${response.status}`);
  }

  const data = (await response.json()) as { content: string };
  return data.content;
}
