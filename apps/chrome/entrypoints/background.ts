import { defineBackground } from "wxt/utils/define-background";
import { BILIBILI_SEGMENT_VERSION, parseSource, sourceLink } from "@notidian/core";
import type { Overview, Segment } from "@notidian/core";
import { runAi, sendNotion, testNotionConnection, testProviderConnection } from "../adapters/ai";
import type { CaptureReply, DraftNoteReply, VideoChaptersReply, WorkerMessage } from "../adapters/messages";
import { fetchVideoCapture } from "../adapters/sources";
import { isAllowedYouTubeCapture } from "../adapters/youtube-lang";
import {
  clearTranscriptCache,
  deleteTaskState,
  getRecord,
  listTaskStates,
  readPreferences,
  saveCapture,
  saveTaskState,
  updateRecord,
} from "../adapters/storage";

const captionInFlight = new Map<string, Promise<CaptureReply>>();
const chapterGenInFlight = new Map<string, Promise<VideoChaptersReply>>();
const captureLifetime = 30 * 86_400_000;
const aiControllers = new Map<string, AbortController>();
const activeSidePanels = new Map<chrome.runtime.Port, number | undefined>();

const VIDEO_TAB_URL_PATTERNS = [
  "https://www.youtube.com/*",
  "https://youtube.com/*",
  "https://m.youtube.com/*",
  "https://music.youtube.com/*",
  "https://www.bilibili.com/video/*",
  "https://www.bilibili.com/list/*",
];

function isPanelOpenInWindow(windowId?: number): boolean {
  if (activeSidePanels.size === 0) return false;
  if (windowId === undefined) return true;
  for (const panelWindowId of activeSidePanels.values()) {
    if (panelWindowId === undefined || panelWindowId === windowId) return true;
  }
  return false;
}

async function syncPanelStateToTabs(targetWindowId?: number) {
  const tabs = await chrome.tabs
    .query({
      url: VIDEO_TAB_URL_PATTERNS,
      ...(targetWindowId !== undefined && { windowId: targetWindowId }),
    })
    .catch(() => []);
  for (const tab of tabs) {
    if (tab.id === undefined) continue;
    const active = isPanelOpenInWindow(tab.windowId);
    void chrome.tabs.sendMessage(tab.id, { kind: "panel-state", active }).catch(() => undefined);
  }
}

function hasConfiguredAi(prefs: Awaited<ReturnType<typeof readPreferences>>): boolean {
  const active = prefs.providers.find((p) => p.id === prefs.activeProvider) ?? prefs.providers[0];
  const isLocal = Boolean(active?.endpoint && /^http:\/\/(?:localhost|127\.0\.0\.1)\b/u.test(active.endpoint));
  return Boolean(active && active.endpoint.trim() && active.model.trim() && (active.apiKey.trim() || active.apiKeyRequired === false || isLocal));
}

function batchSegments(rows: Segment[], maxCharacters: number, maxRows: number): Segment[][] {
  const result: Segment[][] = [];
  let group: Segment[] = [];
  let size = 0;
  for (const row of rows) {
    if (group.length && (size + row.text.length > maxCharacters || group.length >= maxRows)) {
      result.push(group);
      group = [];
      size = 0;
    }
    group.push(row);
    size += row.text.length;
  }
  if (group.length) result.push(group);
  return result;
}

async function broadcastChaptersToTabs(sourceId: string, overview?: Overview, durationMs?: number) {
  const prefs = await readPreferences().catch(() => undefined);
  const showBar = prefs?.showVideoChapterBar !== false;
  const tabs = await chrome.tabs.query({
    url: [
      "https://www.youtube.com/*",
      "https://youtube.com/*",
      "https://m.youtube.com/*",
      "https://music.youtube.com/*",
      "https://www.bilibili.com/video/*",
      "https://www.bilibili.com/list/*",
    ],
  }).catch(() => []);
  for (const tab of tabs) {
    if (tab.id === undefined) continue;
    const parsed = tab.url ? parseSource(tab.url) : null;
    if (parsed?.id === sourceId || (tab.url && tab.url.includes("/list/"))) {
      void chrome.tabs.sendMessage(tab.id, {
        kind: "chapters-updated",
        sourceId,
        overview,
        durationMs,
        showBar,
      }).catch(() => undefined);
    }
  }
  void chrome.runtime.sendMessage({ kind: "overview-updated", sourceId }).catch(() => undefined);
}

async function getVideoChaptersForPage(url: string): Promise<VideoChaptersReply> {
  const source = parseSource(url);
  const prefs = await readPreferences();
  const hasAi = hasConfiguredAi(prefs);
  if (!source || source.kind === "wechat") {
    return {
      sourceId: source?.id ?? "",
      showBar: false,
      autoGenerate: false,
      hasAi,
      generating: false,
    };
  }
  const rawRecord = await getRecord(source.id);
  const record = rawRecord && isAllowedYouTubeCapture(rawRecord.capture) ? rawRecord : undefined;
  return {
    sourceId: source.id,
    durationMs: record?.capture.durationMs,
    overview: record?.overview,
    showBar: prefs.showVideoChapterBar !== false,
    autoGenerate: prefs.showVideoChapterBar !== false,
    hasAi,
    generating: chapterGenInFlight.has(source.id),
    accent: prefs.accent,
  };
}

async function generateVideoChaptersForPage(url: string, tabId?: number): Promise<VideoChaptersReply> {
  const source = parseSource(url);
  if (!source || source.kind === "wechat") throw new Error("仅支持视频页面生成章节进度条");
  const existingJob = chapterGenInFlight.get(source.id);
  if (existingJob) return existingJob;

  const job = (async (): Promise<VideoChaptersReply> => {
    const prefs = await readPreferences();
    const hasAi = hasConfiguredAi(prefs);
    if (!hasAi) throw new Error("请先在设置中配置 AI 模型 API Key");

    let record = await getRecord(source.id);
    if (record && !isAllowedYouTubeCapture(record.capture)) {
      record = undefined;
    }
    if (!record) {
      for (let attempt = 0; attempt < 30 && !record; attempt += 1) {
        const reply = await loadCapture({ kind: "capture", url: source.url, page: { tabId } });
        if ("record" in reply) record = reply.record;
        else await new Promise((resolve) => setTimeout(resolve, 2_000));
      }
    }
    if (!record || !record.capture.segments.length) {
      throw new Error("未获取到视频字幕，无法生成章节");
    }

    const overviewLanguage: "zh" | "en" =
      prefs.interfaceLanguage === "en"
        ? "en"
        : prefs.interfaceLanguage === "zh"
          ? "zh"
          : /^en\b/iu.test(chrome.i18n.getUILanguage?.() ?? "")
            ? "en"
            : "zh";

    const result: Overview = { summary: "", chapters: [], quotes: [] };
    const userNotes = record.annotations.filter((a) => a.kind === "annotation").map((a) => a.text);
    for (const rows of batchSegments(record.capture.segments, 18_000, 140)) {
      const output = await runAi({
        task: "overview",
        title: record.properties?.title || record.capture.title,
        channelName: record.properties?.author || record.capture.author,
        videoDescription: record.properties?.description || record.capture.description,
        durationMs: record.capture.durationMs,
        overviewLanguage,
        userAnnotations: userNotes,
        rows,
      });
      if (output.task !== "overview") continue;
      result.summary = [result.summary, output.overview.summary].filter(Boolean).join("\n\n");
      result.chapters.push(...output.overview.chapters);
      result.quotes.push(...output.overview.quotes);
    }
    result.quotes.sort((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0));

    await updateRecord(source.id, (value) => {
      value.overview = result;
    });
    await broadcastChaptersToTabs(source.id, result, record.capture.durationMs);

    return {
      sourceId: source.id,
      durationMs: record.capture.durationMs,
      overview: result,
      showBar: prefs.showVideoChapterBar !== false,
      autoGenerate: prefs.showVideoChapterBar !== false,
      hasAi: true,
      generating: false,
    };
  })().finally(() => {
    chapterGenInFlight.delete(source.id);
  });

  chapterGenInFlight.set(source.id, job);
  return job;
}

function isExtensionFullPage(url?: string): boolean {
  if (!url) return false;
  const base = chrome.runtime.getURL("");
  return url.startsWith(base + "reader.html") || url.startsWith(base + "options.html");
}

async function closePanelForTab(tabId?: number, windowId?: number) {
  const sidePanelApi = chrome.sidePanel as typeof chrome.sidePanel & {
    close?: (options: { tabId?: number; windowId?: number }) => Promise<void>;
  };
  if (typeof sidePanelApi.close === "function") {
    if (tabId !== undefined) {
      try {
        await sidePanelApi.close({ tabId });
        return;
      } catch {
        // Chrome 145+ rejects tabId when the visible instance is global; fall back to windowId.
      }
    }
    if (windowId !== undefined) {
      await sidePanelApi.close({ windowId }).catch(() => undefined);
    }
  }
}

async function reconcilePanelForTab(tabId: number, url?: string, windowId?: number) {
  if (!url) return;
  if (isExtensionFullPage(url)) {
    await closePanelForTab(tabId, windowId);
    await chrome.sidePanel.setOptions({ tabId, enabled: false }).catch(() => undefined);
    return;
  }
  // Re-enable side panel when navigating back to a supported video/article or normal page
  await chrome.sidePanel.setOptions({ tabId, path: "sidepanel.html", enabled: true }).catch(() => undefined);
}

async function loadCapture(message: Extract<WorkerMessage, { kind: "capture" }>): Promise<CaptureReply> {
  const source = parseSource(message.url);
  if (!source || source.kind === "wechat") throw new Error("请使用可读取的视频链接");
  const cached = await getRecord(source.id);
  const staleBilibiliSegmentation =
    cached?.capture.source.kind === "bilibili" &&
    (cached.capture.segmentVersion ?? 0) < BILIBILI_SEGMENT_VERSION &&
    cached.annotations.length === 0;
  const invalidYouTubeLanguage = Boolean(cached && !isAllowedYouTubeCapture(cached.capture));
  if (
    cached &&
    !message.page?.refresh &&
    !staleBilibiliSegmentation &&
    !invalidYouTubeLanguage &&
    cached.updatedAt > 0 &&
    Date.now() - cached.updatedAt < captureLifetime
  ) {
    return { record: cached };
  }
  const running = captionInFlight.get(source.id);
  if (running) return running;

  const work = (async (): Promise<CaptureReply> => {
    const settings = await readPreferences();
    const translateToEnglish = hasConfiguredAi(settings)
      ? async (title: string, rows: Segment[]): Promise<Segment[]> => {
          const translatedMap = new Map<string, string>();
          for (const batch of batchSegments(rows, 2_400, 12)) {
            const output = await runAi({
              task: "translate",
              language: "en",
              videoTitle: title,
              rows: batch,
            });
            if (output.task !== "translate") continue;
            for (const item of output.rows) {
              if (item.text.trim()) translatedMap.set(item.id, item.text.trim());
            }
          }
          if (translatedMap.size < Math.ceil(rows.length * 0.5)) return [];
          return rows.map((row) => ({ ...row, text: translatedMap.get(row.id) ?? "" })).filter((row) => row.text.length > 0);
        }
      : undefined;
    const result = await fetchVideoCapture(source, settings.supadataKey, message.page ?? {}, { translateToEnglish });
    return "pending" in result ? { pending: true } : { record: await saveCapture(result.capture) };
  })().finally(() => captionInFlight.delete(source.id));
  captionInFlight.set(source.id, work);
  return work;
}

async function markInterruptedTasksOnStartup() {
  try {
    const tasks = await listTaskStates();
    for (const task of tasks) {
      if (task.status === "running" && !aiControllers.has(task.id)) {
        await saveTaskState({ ...task, status: "interrupted", error: "后台重启导致任务中断，可重新执行" });
      }
    }
  } catch {
    /* ignore */
  }
}

async function draftNoteAtTimestamp(url: string, rawTimeMs: number, tabId?: number): Promise<DraftNoteReply> {
  const source = parseSource(url);
  if (!source) throw new Error("无法识别当前页面来源");
  const timeMs = Math.max(0, Math.round(rawTimeMs - 3_000));
  let record = await getRecord(source.id);
  if (record && !isAllowedYouTubeCapture(record.capture)) {
    record = undefined;
  }
  if (!record && source.kind !== "wechat") {
    const loaded = await loadCapture({ kind: "capture", url: source.url, page: { tabId } });
    if ("record" in loaded) record = loaded.record;
  }
  if (!record) {
    return {
      sourceId: source.id,
      text: "",
      startMs: timeMs,
      timestampedUrl: sourceLink(source, timeMs),
    };
  }
  const segments = record.capture.segments;
  let idx = -1;
  for (let i = 0; i < segments.length; i += 1) {
    if ((segments[i]?.startMs ?? Infinity) <= timeMs) idx = i;
    else break;
  }
  if (idx < 0 && segments.length) idx = 0;
  const targetRow = idx >= 0 ? segments[idx] : undefined;
  let cleanedText = targetRow?.text ?? "";

  if (targetRow && segments.length) {
    const beforeText = segments.slice(Math.max(0, idx - 2), idx).map((s) => s.text).join(" ");
    const afterText = segments.slice(idx + 1, idx + 5).map((s) => s.text).join(" ");
    const fullContext = segments.slice(Math.max(0, idx - 8), idx + 13).map((s) => s.text).join("\n");
    try {
      const result = await runAi({
        task: "note",
        mode: "cleanup",
        videoTitle: record.capture.title,
        text: targetRow.text,
        beforeText,
        afterText,
        context: fullContext,
      });
      if (result.task === "note" && result.text.trim()) {
        cleanedText = result.text.trim();
      }
    } catch {
      /* Fallback to raw transcript line when AI is not configured or unavailable */
    }
  }

  return {
    sourceId: source.id,
    text: cleanedText,
    startMs: timeMs,
    segmentId: targetRow?.id,
    timestampedUrl: sourceLink(source, timeMs),
  };
}

async function commitNoteFromPage(
  url: string,
  payload: { text: string; annotation?: string; startMs: number; segmentId?: string },
  tabId?: number,
): Promise<{ saved: boolean; timestampedUrl: string; text: string }> {
  const source = parseSource(url);
  if (!source) throw new Error("无法识别当前页面来源");
  let record = await getRecord(source.id);
  if (record && !isAllowedYouTubeCapture(record.capture)) {
    record = undefined;
  }
  if (!record && source.kind !== "wechat") {
    const loaded = await loadCapture({ kind: "capture", url: source.url, page: { tabId } });
    if ("record" in loaded) record = loaded.record;
  }
  const finalText = payload.text.trim() || "播放笔记";
  if (record) {
    const now = Date.now();
    await updateRecord(source.id, (current) => {
      current.annotations.push({
        id: crypto.randomUUID(),
        kind: "note",
        text: finalText,
        quote: payload.annotation?.trim() || undefined,
        createdAt: now,
        startMs: payload.startMs,
        segmentId: payload.segmentId,
      });
    });
    void chrome.runtime.sendMessage({ kind: "notes-updated", sourceId: source.id }).catch(() => undefined);
    return { saved: true, timestampedUrl: sourceLink(source, payload.startMs), text: finalText };
  }
  return { saved: false, timestampedUrl: sourceLink(source, payload.startMs), text: finalText };
}

export default defineBackground(() => {
  void chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" }).catch(() => undefined);
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);
  void markInterruptedTasksOnStartup();

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== "notidian-sidepanel" || port.sender?.id !== chrome.runtime.id) return;
    activeSidePanels.set(port, undefined);
    void syncPanelStateToTabs();

    port.onMessage.addListener((msg: unknown) => {
      if (
        msg &&
        typeof msg === "object" &&
        "kind" in msg &&
        msg.kind === "panel-window" &&
        "windowId" in msg &&
        typeof msg.windowId === "number"
      ) {
        activeSidePanels.set(port, msg.windowId);
        void syncPanelStateToTabs();
      }
    });

    port.onDisconnect.addListener(() => {
      const prevWinId = activeSidePanels.get(port);
      activeSidePanels.delete(port);
      void syncPanelStateToTabs(prevWinId);
    });
  });

  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    const url = changeInfo.url || (changeInfo.status === "loading" || changeInfo.status === "complete" ? tab.pendingUrl || tab.url : "");
    if (!url) return;
    void reconcilePanelForTab(tabId, url, tab.windowId);
    if (changeInfo.status === "complete" || changeInfo.url) {
      void chrome.tabs.sendMessage(tabId, { kind: "panel-state", active: isPanelOpenInWindow(tab.windowId) }).catch(() => undefined);
    }
  });

  chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
    void chrome.tabs.get(tabId).then(
      (tab) => reconcilePanelForTab(tabId, tab.url || tab.pendingUrl, windowId),
      () => undefined,
    );
    void chrome.tabs.sendMessage(tabId, { kind: "panel-state", active: isPanelOpenInWindow(windowId) }).catch(() => undefined);
  });

  chrome.runtime.onInstalled.addListener((details) => {
    if (details.reason === "install") {
      void readPreferences().then((prefs) => {
        const hasKey = Boolean(prefs.supadataKey.trim() || prefs.providers.some((p) => p.apiKey.trim()));
        if (!hasKey) void chrome.runtime.openOptionsPage();
      });
    }
  });

  chrome.runtime.onMessage.addListener((raw: unknown, sender, reply) => {
    if (sender.id !== chrome.runtime.id || !raw || typeof raw !== "object" || !("kind" in raw)) return false;

    const kind = (raw as { kind: unknown }).kind;

    if (sender.tab?.id !== undefined && sender.frameId === 0 && kind === "get-panel-state") {
      reply({ active: isPanelOpenInWindow(sender.tab.windowId) });
      return false;
    }

    // Messages from content script on supported pages
    const pageUrlCandidate =
      sender.url && parseSource(sender.url)
        ? sender.url
        : sender.url?.startsWith("https://www.bilibili.com/list/") &&
            "url" in raw &&
            typeof raw.url === "string" &&
            parseSource(raw.url)
          ? raw.url
          : "";
    if (sender.tab?.id !== undefined && sender.frameId === 0 && pageUrlCandidate) {
      if (kind === "open-panel") {
        // Opening on the injected button's gesture must start before any await.
        void chrome.sidePanel
          .open({ tabId: sender.tab.id })
          .then(
            () => reply({ opened: true }),
            () => reply({ opened: false }),
          );
        return true;
      }
      if (kind === "draft-note" && "timeMs" in raw && typeof raw.timeMs === "number" && Number.isFinite(raw.timeMs)) {
        void draftNoteAtTimestamp(pageUrlCandidate, raw.timeMs, sender.tab.id).then(
          (data) => reply({ data }),
          (error: unknown) => reply({ error: error instanceof Error ? error.message : "笔记准备失败" }),
        );
        return true;
      }
      if (kind === "commit-note" && "text" in raw && typeof raw.text === "string") {
        const msg = raw as { text: string; annotation?: string; startMs?: number; segmentId?: string };
        void commitNoteFromPage(
          pageUrlCandidate,
          {
            text: msg.text,
            annotation: typeof msg.annotation === "string" ? msg.annotation : undefined,
            startMs: typeof msg.startMs === "number" && Number.isFinite(msg.startMs) ? Math.max(0, Math.round(msg.startMs)) : 0,
            segmentId: typeof msg.segmentId === "string" ? msg.segmentId : undefined,
          },
          sender.tab.id,
        ).then(
          (data) => reply({ data }),
          (error: unknown) => reply({ error: error instanceof Error ? error.message : "保存笔记失败" }),
        );
        return true;
      }
      if (kind === "get-video-chapters") {
        void getVideoChaptersForPage(pageUrlCandidate).then(
          (data) => reply({ data }),
          (error: unknown) => reply({ error: error instanceof Error ? error.message : "读取章节失败" }),
        );
        return true;
      }
      if (kind === "generate-video-chapters") {
        void generateVideoChaptersForPage(pageUrlCandidate, sender.tab.id).then(
          (data) => reply({ data }),
          (error: unknown) => reply({ error: error instanceof Error ? error.message : "生成章节失败" }),
        );
        return true;
      }
      if (kind === "quick-note" && "timeMs" in raw && typeof raw.timeMs === "number" && Number.isFinite(raw.timeMs)) {
        const tabId = sender.tab.id;
        const pageUrl = pageUrlCandidate;
        void (async () => {
          const drafted = await draftNoteAtTimestamp(pageUrl, raw.timeMs as number, tabId);
          return commitNoteFromPage(
            pageUrl,
            { text: drafted.text || "播放笔记", startMs: drafted.startMs, segmentId: drafted.segmentId },
            tabId,
          );
        })().then(
          (data) => reply({ data }),
          (error: unknown) => reply({ error: error instanceof Error ? error.message : "快速记笔记失败" }),
        );
        return true;
      }
    }

    // Extension internal pages only (sidepanel, reader, options)
    if (!sender.url?.startsWith(chrome.runtime.getURL(""))) return false;

    const message = raw as WorkerMessage;
    const handle = async () => {
      switch (message.kind) {
        case "capture":
          return loadCapture(message);
        case "ai": {
          const controller = new AbortController();
          const runId = message.runId || crypto.randomUUID();
          aiControllers.set(runId, controller);
          await saveTaskState({
            id: runId,
            sourceId: message.sourceId,
            task: message.input.task,
            status: "running",
            startedAt: Date.now(),
          }).catch(() => undefined);
          try {
            const result = await runAi(message.input, controller);
            await deleteTaskState(runId).catch(() => undefined);
            return result;
          } catch (error) {
            if (controller.signal.aborted) {
              await deleteTaskState(runId).catch(() => undefined);
            } else {
              await saveTaskState({
                id: runId,
                sourceId: message.sourceId,
                task: message.input.task,
                status: "failed",
                startedAt: Date.now(),
                error: error instanceof Error ? error.message : "模型请求失败",
              }).catch(() => undefined);
            }
            throw error;
          } finally {
            if (aiControllers.get(runId) === controller) aiControllers.delete(runId);
          }
        }
        case "cancel-ai": {
          aiControllers.get(message.runId)?.abort(new Error("操作已停止"));
          await deleteTaskState(message.runId).catch(() => undefined);
          return { stopped: true };
        }
        case "test-provider": {
          const sample = await testProviderConnection(message.provider);
          return { ok: true, sample };
        }
        case "notion":
          return { url: await sendNotion(message.title, message.markdown, message.embedUrl) };
        case "test-notion":
          return testNotionConnection(message.token, message.parent);
        case "clear-cache":
          return clearTranscriptCache();
        case "check-config": {
          const prefs = await readPreferences();
          const active = prefs.providers.find((p) => p.id === prefs.activeProvider) ?? prefs.providers[0];
          const isLocal = Boolean(active?.endpoint && /^http:\/\/(?:localhost|127\.0\.0\.1)\b/u.test(active.endpoint));
          return {
            hasSupadata: Boolean(prefs.supadataKey.trim()),
            hasAi: Boolean(active && active.endpoint.trim() && active.model.trim() && (active.apiKey.trim() || active.apiKeyRequired === false || isLocal)),
            hasObsidian: Boolean(prefs.obsidianVault.trim() || prefs.obsidianFolder.trim()),
            hasNotion: Boolean(prefs.notionToken.trim() && prefs.notionParent.trim()),
          };
        }
        case "list-tasks":
          return { tasks: await listTaskStates() };
        case "dismiss-task":
          await deleteTaskState(message.id);
          return { ok: true };
        case "close-panel": {
          await closePanelForTab(message.tabId, message.windowId);
          if (message.tabId !== undefined) {
            await chrome.sidePanel.setOptions({ tabId: message.tabId, enabled: false }).catch(() => undefined);
          }
          return { ok: true };
        }
        case "broadcast-chapters": {
          const rec = await getRecord(message.sourceId);
          await broadcastChaptersToTabs(message.sourceId, rec?.overview, rec?.capture.durationMs);
          return { ok: true };
        }
        case "capture-tab-screenshot": {
          const opts: chrome.extensionTypes.ImageDetails = { format: "jpeg", quality: 85 };
          const dataUrl =
            message.windowId !== undefined
              ? await chrome.tabs.captureVisibleTab(message.windowId, opts)
              : await chrome.tabs.captureVisibleTab(opts);
          return { dataUrl };
        }
        default:
          throw new Error("扩展消息无效");
      }
    };
    void handle().then(
      (data) => reply({ data }),
      (error: unknown) => reply({ error: error instanceof Error ? error.message : "操作失败" }),
    );
    return true;
  });
});
