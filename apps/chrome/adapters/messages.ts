import type { Overview } from "@notidian/core";
import type { AiResult, AiTask } from "./ai";
import type { PageInfo } from "./sources";
import type { AiTaskState, CaptureRecord, Provider } from "./storage";

export interface VideoChaptersReply {
  sourceId: string;
  durationMs?: number;
  overview?: Overview;
  showBar: boolean;
  autoGenerate: boolean;
  hasAi: boolean;
  generating: boolean;
  accent?: string;
}

export interface DraftNoteReply {
  sourceId: string;
  text: string;
  startMs: number;
  segmentId?: string;
  timestampedUrl: string;
}

export type WorkerMessage =
  | { kind: "capture"; url: string; page: PageInfo }
  | { kind: "ai"; input: AiTask; runId?: string; sourceId?: string }
  | { kind: "cancel-ai"; runId: string }
  | { kind: "test-provider"; provider: Provider }
  | { kind: "notion"; title: string; markdown: string; embedUrl?: string }
  | { kind: "test-notion"; token: string; parent: string }
  | { kind: "clear-cache" }
  | { kind: "check-config" }
  | { kind: "list-tasks" }
  | { kind: "dismiss-task"; id: string }
  | { kind: "close-panel"; tabId?: number; windowId?: number }
  | { kind: "broadcast-chapters"; sourceId: string }
  | { kind: "capture-tab-screenshot"; windowId?: number };

export type CaptureReply = { record: CaptureRecord } | { pending: true };

type Reply<T extends WorkerMessage> =
  T["kind"] extends "capture" ? CaptureReply
  : T["kind"] extends "ai" ? AiResult
  : T["kind"] extends "cancel-ai" ? { stopped: true }
  : T["kind"] extends "test-provider" ? { ok: true; sample: string }
  : T["kind"] extends "notion" ? { url: string }
  : T["kind"] extends "test-notion" ? { user: string; pageTitle: string }
  : T["kind"] extends "clear-cache" ? { removedCaptures: number; prunedCaptures: number }
  : T["kind"] extends "check-config" ? { hasSupadata: boolean; hasAi: boolean; hasObsidian: boolean; hasNotion: boolean }
  : T["kind"] extends "list-tasks" ? { tasks: AiTaskState[] }
  : T["kind"] extends "capture-tab-screenshot" ? { dataUrl: string }
  : { ok: true };

export async function askWorker<T extends WorkerMessage>(message: T): Promise<Reply<T>> {
  const reply = (await chrome.runtime.sendMessage(message)) as { data?: Reply<T>; error?: string } | undefined;
  if (!reply?.data) throw new Error(reply?.error || "扩展后台未响应");
  return reply.data;
}

export interface Playing {
  url: string;
  title: string;
  author: string;
  timeMs: number;
  durationMs: number;
  playing: boolean;
}

export interface FrameCaptureReply {
  dataUrl?: string;
  fallbackRect?: { x: number; y: number; width: number; height: number; dpr: number };
  timeMs?: number;
  error?: string;
}

export type PlayerCommand =
  | { kind: "inspect" }
  | { kind: "seek" | "rate"; value: number }
  | { kind: "paused"; value: boolean }
  | { kind: "capture-frame"; seekMs?: number }
  | { kind: "chapters-updated"; sourceId: string; overview?: Overview; durationMs?: number; showBar?: boolean }
  | { kind: "panel-state"; active: boolean };
