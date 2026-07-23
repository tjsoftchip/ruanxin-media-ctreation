import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { dataDir } from "./storage.js";

export type TaskType =
  | "character_image"
  | "costume_image"
  | "scene_image"
  | "scene_video"
  | "scene_audio"
  | "episode_export";

export interface Task {
  id: string;
  workspaceId: string;
  type: TaskType;
  status: "pending" | "running" | "completed" | "failed";
  payload: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export type TaskStatus = Task["status"];

const queueDir = path.join(dataDir, "task-queue");

async function ensureDir(): Promise<void> {
  if (!existsSync(queueDir)) {
    await mkdir(queueDir, { recursive: true });
  }
}

function taskFilePath(workspaceId: string): string {
  return path.join(queueDir, `${workspaceId}.json`);
}

async function readTasks(workspaceId: string): Promise<Task[]> {
  try {
    const raw = await readFile(taskFilePath(workspaceId), "utf-8");
    return JSON.parse(raw) as Task[];
  } catch {
    return [];
  }
}

async function writeTasks(workspaceId: string, tasks: Task[]): Promise<void> {
  await ensureDir();
  await writeFile(taskFilePath(workspaceId), JSON.stringify(tasks, null, 2));
}

export async function createTask(params: {
  workspaceId: string;
  type: TaskType;
  payload: Record<string, unknown>;
}): Promise<Task> {
  const tasks = await readTasks(params.workspaceId);
  const now = new Date().toISOString();
  const task: Task = {
    id: `task-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    workspaceId: params.workspaceId,
    type: params.type,
    status: "pending",
    payload: params.payload,
    createdAt: now,
    updatedAt: now,
  };
  tasks.push(task);
  await writeTasks(params.workspaceId, tasks);
  return task;
}

export async function listTasks(
  workspaceId: string,
  filter?: { status?: TaskStatus; type?: TaskType }
): Promise<Task[]> {
  const tasks = await readTasks(workspaceId);
  let filtered = tasks;
  if (filter?.status) filtered = filtered.filter((t) => t.status === filter.status);
  if (filter?.type) filtered = filtered.filter((t) => t.type === filter.type);
  return filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function updateTask(
  workspaceId: string,
  taskId: string,
  updates: Partial<Pick<Task, "status" | "result" | "error">>
): Promise<Task | null> {
  const tasks = await readTasks(workspaceId);
  const idx = tasks.findIndex((t) => t.id === taskId);
  if (idx < 0) return null;
  tasks[idx] = {
    ...tasks[idx],
    ...updates,
    updatedAt: new Date().toISOString(),
  };
  await writeTasks(workspaceId, tasks);
  return tasks[idx];
}

export function getNextPendingTaskSync(): Task | null {
  if (!existsSync(queueDir)) return null;
  const files = readdirSync(queueDir).filter((f) => f.endsWith(".json"));
  for (const file of files) {
    const wsId = file.replace(/\.json$/, "");
    try {
      const raw = readFileSync(taskFilePath(wsId), "utf-8");
      const tasks: Task[] = JSON.parse(raw);
      const pending = tasks.find((t) => t.status === "pending");
      if (pending) return pending;
    } catch {
      continue;
    }
  }
  return null;
}
