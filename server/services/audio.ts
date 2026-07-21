import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { StoredAudiobookWorkspace, StoredWorkspace, WorkspaceIndex, AudiobookCharacter } from "../types.js";
import { audioFilesDir, workspacesDir, normalizeStoredWorkspace, buildWorkspaceIndexItem } from "./storage.js";
import { writeJsonFile } from "./fs.js";

export const AUDIO_FILE_PREFIX = "file://";

/**
 * 将 base64 音频数据保存为独立文件，返回文件引用路径。
 */
export async function saveAudioToFile(workspaceId: string, productId: string, dataUrl: string): Promise<string> {
  const dir = path.join(audioFilesDir, workspaceId);
  await mkdir(dir, { recursive: true });

  const base64Match = dataUrl.match(/^data:[^;]+;base64,(.+)$/);
  if (!base64Match) {
    throw new Error("Invalid audio data URL format");
  }

  const ext = dataUrl.includes("audio/wav") || dataUrl.includes("audio/x-wav") ? "wav" : "mp3";
  const fileName = `${productId}.${ext}`;
  const filePath = path.join(dir, fileName);

  await writeFile(filePath, base64Match[1], "utf-8");
  return `${AUDIO_FILE_PREFIX}${workspaceId}/${fileName}`;
}

/**
 * 将文件引用路径解析为 base64 data URL。
 */
export async function resolveAudioDataUrl(ref: string | null): Promise<string | null> {
  if (!ref || !ref.startsWith(AUDIO_FILE_PREFIX)) {
    return ref;
  }
  const relativePath = ref.slice(AUDIO_FILE_PREFIX.length);
  const filePath = path.join(audioFilesDir, relativePath);
  try {
    const base64 = await readFile(filePath, "utf-8");
    const ext = relativePath.split(".").pop();
    const mime = ext === "mp3" ? "audio/mpeg" : "audio/wav";
    return `data:${mime};base64,${base64}`;
  } catch {
    return null;
  }
}

/**
 * 批量解析 workspace 中所有产品的音频引用。
 */
export async function resolveWorkspaceAudioUrls(workspace: StoredWorkspace): Promise<void> {
  if (workspace.type !== "audiobook") return;
  const audiobook = workspace as StoredAudiobookWorkspace;

  for (const chapter of audiobook.chapters) {
    for (const product of chapter.products) {
      if (product.audioDataUrl?.startsWith(AUDIO_FILE_PREFIX)) {
        product.audioDataUrl = await resolveAudioDataUrl(product.audioDataUrl);
      }
    }
  }

  for (const character of audiobook.characters) {
    if (character.voiceDataUrl?.startsWith(AUDIO_FILE_PREFIX)) {
      character.voiceDataUrl = await resolveAudioDataUrl(character.voiceDataUrl);
    }
    if (character.referenceAudioDataUrl?.startsWith(AUDIO_FILE_PREFIX)) {
      character.referenceAudioDataUrl = await resolveAudioDataUrl(character.referenceAudioDataUrl) ?? undefined;
    }
  }
}

/**
 * 解析有声书工作区中所有角色的音频文件引用为 data URL（不解析产品音频）。
 */
export async function resolveCharacterAudioUrlsOnly(audiobook: StoredAudiobookWorkspace): Promise<void> {
  for (const character of audiobook.characters) {
    if (character.voiceDataUrl?.startsWith(AUDIO_FILE_PREFIX)) {
      character.voiceDataUrl = await resolveAudioDataUrl(character.voiceDataUrl);
    }
    if (character.referenceAudioDataUrl?.startsWith(AUDIO_FILE_PREFIX)) {
      character.referenceAudioDataUrl = await resolveAudioDataUrl(character.referenceAudioDataUrl) ?? undefined;
    }
  }
}

/**
 * 解析单个角色的音频文件引用为 data URL。
 */
export async function resolveCharacterAudioUrls(character: AudiobookCharacter): Promise<void> {
  if (character.voiceDataUrl?.startsWith(AUDIO_FILE_PREFIX)) {
    character.voiceDataUrl = await resolveAudioDataUrl(character.voiceDataUrl);
  }
  if (character.referenceAudioDataUrl?.startsWith(AUDIO_FILE_PREFIX)) {
    character.referenceAudioDataUrl = await resolveAudioDataUrl(character.referenceAudioDataUrl) ?? undefined;
  }
}

/**
 * 启动时迁移：将 workspace JSON 中的内联 base64 音频数据提取到独立文件。
 */
export async function migrateInlineAudio(): Promise<void> {
  const indexPath = path.join(workspacesDir, "index.json");
  let index: WorkspaceIndex;
  try {
    const raw = await readFile(indexPath, "utf-8");
    index = JSON.parse(raw) as WorkspaceIndex;
  } catch {
    return;
  }

  let migratedCount = 0;

  for (const item of index.workspaces) {
    if (item.type !== "audiobook") continue;

    const filePath = path.join(workspacesDir, `${item.id}.json`);
    let raw: string;
    try {
      raw = await readFile(filePath, "utf-8");
    } catch {
      continue;
    }

    const workspace = normalizeStoredWorkspace(JSON.parse(raw));
    if (workspace.type !== "audiobook") continue;

    const audiobook = workspace as StoredAudiobookWorkspace;
    let changed = false;

    for (const chapter of audiobook.chapters) {
      for (const product of chapter.products) {
        if (product.audioDataUrl?.startsWith("data:")) {
          try {
            product.audioDataUrl = await saveAudioToFile(item.id, product.id, product.audioDataUrl);
            changed = true;
          } catch (e) {
            console.warn(`[migration] Failed to extract audio for product ${product.id}:`, e instanceof Error ? e.message : e);
          }
        }
      }
    }

    for (const character of audiobook.characters) {
      if (character.voiceDataUrl?.startsWith("data:")) {
        try {
          character.voiceDataUrl = await saveAudioToFile(item.id, `voice-${character.id}`, character.voiceDataUrl);
          changed = true;
        } catch (e) {
          console.warn(`[migration] Failed to extract voice for character ${character.id}:`, e instanceof Error ? e.message : e);
        }
      }
      if (character.referenceAudioDataUrl?.startsWith("data:")) {
        try {
          character.referenceAudioDataUrl = await saveAudioToFile(item.id, `ref-${character.id}`, character.referenceAudioDataUrl);
          changed = true;
        } catch (e) {
          console.warn(`[migration] Failed to extract reference audio for character ${character.id}:`, e instanceof Error ? e.message : e);
        }
      }
    }

    if (changed) {
      await writeJsonFile(filePath, workspace);
      migratedCount++;
      console.log(`[migration] Extracted inline audio from workspace: ${item.id} (${item.name})`);
    }
  }

  if (migratedCount > 0) {
    console.log(`[migration] Migrated ${migratedCount} audiobook workspace(s) with inline audio to files.`);
  }

  await refreshIndex();
}

/** 刷新 index.json，为所有 workspace 补充统计信息 */
export async function refreshIndex(): Promise<void> {
  const indexPath = path.join(workspacesDir, "index.json");
  let index: WorkspaceIndex;
  try {
    const raw = await readFile(indexPath, "utf-8");
    index = JSON.parse(raw) as WorkspaceIndex;
  } catch {
    return;
  }

  let changed = false;
  for (const item of index.workspaces) {
    if (item.characterCount !== undefined || item.nodeCount !== undefined) continue;
    try {
      const raw = await readFile(path.join(workspacesDir, `${item.id}.json`), "utf-8");
      const workspace = normalizeStoredWorkspace(JSON.parse(raw));
      const enriched = buildWorkspaceIndexItem(workspace);
      Object.assign(item, enriched);
      changed = true;
    } catch {
      // skip
    }
  }

  if (changed) {
    await writeJsonFile(indexPath, index);
    console.log("[migration] Refreshed index.json with workspace statistics.");
  }
}
