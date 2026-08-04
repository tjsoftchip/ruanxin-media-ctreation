import type { Express, NextFunction } from "express";
import { getLlmConfig, buildLlmHeaders } from "../services/llm.js";
import { fetchWithProxy } from "../proxy.js";
import { getCustomPrompt } from "./prompts.js";
import { parseJson, extractMessageContent } from "../util.js";

export function registerVoiceRoutes(app: Express): void {
  app.post("/api/voice-style/optimize", async (req, res, next) => {
    const startedAt = Date.now();

    try {
      const llm = await getLlmConfig(req);
      if (!llm.apiKey) {
        res.status(500).json({
          error: "MIMO_API_KEY is not configured. Copy .env.example to .env and set your key."
        });
        return;
      }

      const style = String(req.body?.style || "").trim();
      if (!style) {
        res.status(400).json({ error: "Voice style text is required." });
        return;
      }

      const customPrompt = await getCustomPrompt("voice-style-optimize");
      const defaultUserContent = [
        "请优化下面的语音风格描述：",
        "",
        "要求：",
        "1. 只保留三个核心要素：情感、语气、语速。",
        "2. 不要补充其他内容，精炼表达。",
        "3. 控制在 15 字左右。",
        "",
        `用户原文：${style}`
      ].join("\n");

      const userContent = customPrompt
        ? customPrompt.replace(/\{style\}/g, style)
        : defaultUserContent;

      const payload = {
        model: llm.modelName,
        messages: [
          {
            role: "system",
            content: customPrompt
              ? "只输出优化后的提示词，不要解释，不要使用 Markdown。"
              : "你是专业的 TTS 语音风格提示词编辑。你的任务是把用户的语音风格描述优化为简短精炼的导演文本。只输出优化后的提示词，不要解释，不要使用 Markdown。"
          },
          {
            role: "user",
            content: userContent
          }
        ],
        temperature: 0.6
      };

      const upstreamResponse = await fetchWithProxy(`${llm.baseUrl}/chat/completions`, {
        method: "POST",
        headers: buildLlmHeaders(llm.apiKey),
        body: JSON.stringify(payload)
      }, llm.proxyUrl);

      const responseText = await upstreamResponse.text();
      const elapsedMs = Date.now() - startedAt;
      const parsed = parseJson(responseText);

      if (!upstreamResponse.ok) {
        res.status(upstreamResponse.status).json({
          error: "MiMo style optimization request failed.",
          status: upstreamResponse.status,
          elapsedMs,
          details: parsed ?? responseText
        });
        return;
      }

      const optimizedText = extractMessageContent(parsed);
      if (!optimizedText) {
        res.status(502).json({
          error: "MiMo response did not include choices[0].message.content.",
          elapsedMs,
          details: parsed
        });
        return;
      }

      res.json({
        optimizedText: optimizedText.trim(),
        elapsedMs
      });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/voice-design/optimize", async (req, res, next) => {
    const startedAt = Date.now();

    try {
      const llm = await getLlmConfig(req);
      if (!llm.apiKey) {
        res.status(500).json({
          error: "MIMO_API_KEY is not configured. Copy .env.example to .env and set your key."
        });
        return;
      }

      const voiceDescription = String(req.body?.voiceDescription || "").trim();
      if (!voiceDescription) {
        res.status(400).json({ error: "Voice design description is required." });
        return;
      }

      const customPrompt = await getCustomPrompt("voice-design-optimize");
      const defaultUserContent = [
        "请润色下面的音色描述，使其更适合用文本设计音色进行语音合成。",
        "",
        "要求：",
        "1. 输出 1 到 4 句中文，清晰描述核心音色特征，不要过长。",
        "2. 优先补全这些维度：性别与年龄、声音质感、情绪/语气、语速/节奏。",
        "3. 可适度加入角色身份、说话风格、使用场景或时代质感，但不要堆砌。",
        "4. 避免互相矛盾的要求，例如童稚声音和强烈 CEO 气场同时出现。",
        "5. 不要使用混响、回声、EQ、压缩、母带等后期制作或音频工程术语。",
        "6. 避免\"普通、正常、外国\"等缺少具体参考的模糊词。",
        "7. 保留用户原本想要的音色方向，不要改成完全不同的声音。",
        "",
        `用户原文：${voiceDescription}`
      ].join("\n");

      const userContent = customPrompt
        ? customPrompt.replace(/\{voiceDescription\}/g, voiceDescription)
        : defaultUserContent;

      const payload = {
        model: llm.modelName,
        messages: [
          {
            role: "system",
            content: customPrompt
              ? "只输出润色后的音色描述，不要解释，不要使用 Markdown。"
              : "你是专业的 TTS 音色设计提示词编辑。你的任务是把用户粗略的音色描述润色为适合 mimo-v2.5-tts-voicedesign 模型的 voice design prompt。只输出润色后的音色描述，不要解释，不要使用 Markdown。"
          },
          {
            role: "user",
            content: userContent
          }
        ],
        temperature: 0.45,
        top_p: 0.9
      };

      const upstreamResponse = await fetchWithProxy(`${llm.baseUrl}/chat/completions`, {
        method: "POST",
        headers: buildLlmHeaders(llm.apiKey),
        body: JSON.stringify(payload)
      }, llm.proxyUrl);

      const responseText = await upstreamResponse.text();
      const elapsedMs = Date.now() - startedAt;
      const parsed = parseJson(responseText);

      if (!upstreamResponse.ok) {
        res.status(upstreamResponse.status).json({
          error: "MiMo voice design optimization request failed.",
          status: upstreamResponse.status,
          elapsedMs,
          details: parsed ?? responseText
        });
        return;
      }

      const optimizedText = extractMessageContent(parsed);
      if (!optimizedText) {
        res.status(502).json({
          error: "MiMo response did not include choices[0].message.content.",
          elapsedMs,
          details: parsed
        });
        return;
      }

      res.json({
        optimizedText: optimizedText.trim(),
        elapsedMs
      });
    } catch (error) {
      next(error);
    }
  });
}
