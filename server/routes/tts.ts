import type { Express, NextFunction } from "express";
import multer from "multer";
import { createProviderFromRequest } from "../providers/index.js";
import { dataDir } from "../services/storage.js";
import { maxAudioBytes, resolveVoiceMimeType } from "../util.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxAudioBytes, files: 1 }
});

export function registerTtsRoutes(app: Express): void {
  app.post("/api/tts/voicedesign", async (req, res, next) => {
    const startedAt = Date.now();

    try {
      const body = req.body as { voiceDescription?: string; text?: string; instruction?: string };
      const voiceDescription = String(body?.voiceDescription || "").trim();
      const text = String(body?.text || "").trim();
      const instruction = String(body?.instruction || "").trim();

      if (!voiceDescription) {
        res.status(400).json({ error: "Voice design description is required." });
        return;
      }

      if (!text) {
        res.status(400).json({ error: "Synthesis text is required." });
        return;
      }

      let provider;
      try {
        const headers = req.headers as Record<string, string | string[] | undefined>;
        provider = await createProviderFromRequest(dataDir, headers);
      } catch (error) {
        res.status(500).json({
          error: error instanceof Error ? error.message : "TTS 提供商配置错误"
        });
        return;
      }

      const result = await provider.voiceDesign({ text, voiceDescription, instruction });
      const elapsedMs = Date.now() - startedAt;
      const providerName = provider.name;
      res.json({
        audioDataUrl: result.audioDataUrl,
        fileName: `${providerName}-voicedesign-${new Date().toISOString().replace(/[:.]/g, "-")}.wav`,
        elapsedMs,
        provider: providerName,
        response: {
          audioBytesApprox: Math.floor((result.audioDataUrl.length * 3) / 4),
        }
      });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/tts/voiceclone", upload.single("voice"), async (req, res, next) => {
    const startedAt = Date.now();

    try {
      const text = String((req.body as Record<string, string>).text || "").trim();
      const instruction = String((req.body as Record<string, string>).instruction || "").trim();

      if (!text) {
        res.status(400).json({ error: "Synthesis text is required." });
        return;
      }

      if (!req.file) {
        res.status(400).json({ error: "A reference voice audio file is required." });
        return;
      }

      const voiceMime = resolveVoiceMimeType(req.file);
      if (!voiceMime) {
        res.status(400).json({
          error: "Unsupported audio type. Please upload an mp3, m4a/mp4 audio, or wav file.",
          receivedMimeType: req.file.mimetype,
          fileName: req.file.originalname
        });
        return;
      }

      const audioBase64 = req.file.buffer.toString("base64");
      const referenceAudioDataUrl = `data:${voiceMime};base64,${audioBase64}`;

      let provider;
      try {
        const headers = req.headers as Record<string, string | string[] | undefined>;
        provider = await createProviderFromRequest(dataDir, headers);
      } catch (error) {
        res.status(500).json({
          error: error instanceof Error ? error.message : "TTS 提供商配置错误"
        });
        return;
      }

      const result = await provider.voiceClone({ text, referenceAudioDataUrl, instruction });
      const elapsedMs = Date.now() - startedAt;
      const providerName = provider.name;
      res.json({
        audioDataUrl: result.audioDataUrl,
        fileName: `${providerName}-voiceclone-${new Date().toISOString().replace(/[:.]/g, "-")}.wav`,
        elapsedMs,
        provider: providerName,
        response: {
          audioBytesApprox: Math.floor((result.audioDataUrl.length * 3) / 4),
        }
      });
    } catch (error) {
      next(error);
    }
  });
}
