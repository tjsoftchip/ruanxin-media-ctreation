import type { Express } from "express";
import { registerSettingsRoutes } from "./settings.js";
import { registerPromptsRoutes } from "./prompts.js";
import { registerModelsRoutes } from "./models.js";
import { registerLlmRoutes } from "./llm.js";
import { registerVoiceRoutes } from "./voice.js";
import { registerWorkspacesRoutes } from "./workspaces.js";
import { registerAudiobookRoutes } from "./audiobook.js";
import { registerNovelRoutes } from "./novel.js";
import { registerTtsRoutes } from "./tts.js";
import { registerVideobookRoutes } from "./videobook.js";

export function registerAllRoutes(app: Express): void {
  registerSettingsRoutes(app);
  registerPromptsRoutes(app);
  registerModelsRoutes(app);
  registerLlmRoutes(app);
  registerVoiceRoutes(app);
  registerWorkspacesRoutes(app);
  registerAudiobookRoutes(app);
  registerNovelRoutes(app);
  registerTtsRoutes(app);
  registerVideobookRoutes(app);
}
