// ============================================================
// AI 服务 — 小说创作模块的 LLM 调用封装
// ============================================================

import type { AIResponse, StreamingCallback, KnowledgeItem } from "../../types/novel";

/**
 * 传统（非流式）LLM 调用
 */
export async function callLLM(
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
  options?: {
    temperature?: number;
    maxTokens?: number;
    model?: string;
    apiKey?: string;
  }
): Promise<AIResponse> {
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (options?.apiKey) {
      headers["x-api-key"] = options.apiKey;
    }

    const response = await fetch("/api/llm/chat", {
      method: "POST",
      headers,
      body: JSON.stringify({
        messages,
        temperature: options?.temperature ?? 0.7,
        maxTokens: options?.maxTokens,
        model: options?.model,
      }),
    });

    if (!response.ok) {
      const errorBody = await response.text().catch(() => "");
      return { content: "", error: `HTTP ${response.status}: ${errorBody}` };
    }

    const data = (await response.json()) as { content: string; error?: string };
    return { content: data.content, error: data.error };
  } catch (error) {
    return {
      content: "",
      error: error instanceof Error ? error.message : "LLM 调用失败",
    };
  }
}

/**
 * 流式 LLM 调用
 */
export async function callLLMStreaming(
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>,
  onChunk: StreamingCallback,
  options?: {
    temperature?: number;
    model?: string;
    apiKey?: string;
  }
): Promise<void> {
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (options?.apiKey) {
      headers["x-api-key"] = options.apiKey;
    }

    const response = await fetch("/api/llm/chat/stream", {
      method: "POST",
      headers,
      body: JSON.stringify({
        messages,
        temperature: options?.temperature ?? 0.7,
        model: options?.model,
      }),
    });

    if (!response.ok) {
      const errorBody = await response.text().catch(() => "");
      onChunk({
        content: "",
        isComplete: true,
        error: `HTTP ${response.status}: ${errorBody}`,
      });
      return;
    }

    const reader = response.body?.getReader();
    if (!reader) {
      onChunk({ content: "", isComplete: true, error: "无法读取流" });
      return;
    }

    const decoder = new TextDecoder();
    let fullContent = "";
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const data = line.slice(6).trim();
        if (data === "[DONE]") {
          onChunk({ content: fullContent, isComplete: true, isStreaming: false });
          return;
        }

        try {
          const parsed = JSON.parse(data) as {
            choices?: Array<{ delta?: { content?: string } }>;
          };
          const delta = parsed.choices?.[0]?.delta?.content;
          if (delta) {
            fullContent += delta;
            onChunk({
              content: fullContent,
              isComplete: false,
              isStreaming: true,
            });
          }
        } catch {
          // 忽略解析错误
        }
      }
    }

    onChunk({ content: fullContent, isComplete: true, isStreaming: false });
  } catch (error) {
    onChunk({
      content: "",
      isComplete: true,
      error: error instanceof Error ? error.message : "流式调用失败",
    });
  }
}

/**
 * 构建 prompt（变量替换）
 */
export function buildPrompt(
  template: string,
  variables: Record<string, string>
): string {
  let result = template;
  for (const [key, value] of Object.entries(variables)) {
    result = result.replace(new RegExp(`\\{${key}\\}`, "g"), value);
  }
  return result;
}

/**
 * 从知识库构建上下文字符串
 * @param knowledge 知识库条目列表
 * @param maxChars 每个条目最大字符数（默认 8000）
 * @returns 格式化的知识上下文字符串，无知识时返回空字符串
 */
export function buildKnowledgeContext(knowledge: KnowledgeItem[], maxChars = 8000): string {
  if (!knowledge || knowledge.length === 0) return "";
  const blocks = knowledge
    .map((k) => {
      const content = k.content.length > maxChars ? k.content.substring(0, maxChars) + "..." : k.content;
      return `【参考资料：${k.name}】\n${content}`;
    })
    .join("\n\n");
  return `\n\n### 参考资料 (Knowledge Base)\n${blocks}`;
}
