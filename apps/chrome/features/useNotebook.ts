import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import {
  extractPromptVariables,
  fileStem,
  formatDate,
  formatTime,
  makeObsidianUri,
  parseSource,
  renderCaptureMarkdown,
  renderNoteFileName,
  sourceLink,
} from "@notidian/core";
import type { Annotation, Overview, Segment } from "@notidian/core";
import { askWorker } from "../adapters/messages";
import type { AiTask, ExplanationDetail } from "../adapters/ai";
import type { FrameCaptureReply, PlayerCommand, Playing } from "../adapters/messages";
import { fetchArticle } from "../adapters/sources";
import { isAllowedYouTubeCapture, isChineseLangCode } from "../adapters/youtube-lang";
import {
  READER_THEMES,
  getRecord,
  listEffectiveTemplates,
  listRecords,
  readPreferences,
  saveCapture,
  savePreferences,
  updateRecord,
} from "../adapters/storage";
import type { AiTaskState, CaptureRecord, Preferences } from "../adapters/storage";
import { interfaceLocale } from "./language";

type Mode = "original" | "translated" | "bilingual";
type Draft = {
  kind: Annotation["kind"];
  text: string;
  quote?: string;
  segmentId?: string;
  startMs?: number;
  id?: string;
};

export interface TextSpan {
  text: string;
  color?: string;
  highlightId?: string;
  searchHit?: boolean;
  activeHit?: boolean;
}

const GIMMICK_VOICES = /albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|good news|hysterical|jester|organ|superstar|trinoids|whisper|wobble|zarvox/iu;

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "操作未完成";
}

export function download(name: string, text: string, mediaType: string) {
  const address = URL.createObjectURL(new Blob([text], { type: mediaType }));
  const link = document.createElement("a");
  link.href = address;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(address), 2_000);
}

function batches(rows: Segment[], maxCharacters: number, maxRows: number): Segment[][] {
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

export function useNotebook(surface: "sidepanel" | "reader") {
  const reader = surface === "reader";
  const record = shallowRef<CaptureRecord>();
  const preferences = shallowRef<Preferences>();
  const history = shallowRef<CaptureRecord[]>([]);
  const configStatus = ref<{ hasSupadata: boolean; hasAi: boolean; hasObsidian: boolean; hasNotion: boolean }>();
  const interruptedTasks = ref<AiTaskState[]>([]);
  const urlInput = ref("");
  const pending = ref(false);
  const error = ref("");
  const feedback = ref("");
  const tab = ref<"transcript" | "overview" | "notes">("transcript");
  const displayMode = ref<Mode>("original");
  const showHistory = ref(false);
  const usePolished = ref(true);
  const follow = ref(true);
  const highlighterMode = ref(false);
  const displayPopoverOpen = ref(false);
  const speaking = ref(false);
  const timeMs = ref(0);
  const playback = ref(false);
  const speed = ref(1);
  const search = ref("");
  const match = ref(0);
  const explanation = ref("");
  const explanationDetail = ref<ExplanationDetail | null>(null);
  const explanationMode = ref<"explain" | "translate">("explain");
  const selection = ref<{ row: Segment; text: string }>();
  const draft = ref<Draft>();
  const busy = ref("");
  const capturingRowId = ref<string | null>(null);
  const failedTranslationIds = ref<string[]>([]);
  const includeTranscript = ref(true);
  const exportOpen = ref(false);
  const exportTemplate = ref("");
  const propertyOpen = ref(false);
  const exportTitle = ref("");
  const exportAuthor = ref("");
  const exportDescription = ref("");
  const exportPublished = ref("");
  const exportCreated = ref("");
  const exportTags = ref("");
  const noteColor = ref("#bfdbfe");
  const frame = ref<HTMLIFrameElement>();
  const rowsElement = ref<HTMLElement>();

  const capture = computed(() => record.value?.capture);
  const overview = computed(() => record.value?.overview);
  const uiLocale = computed(() => interfaceLocale(preferences.value?.interfaceLanguage));
  const language = computed<"zh" | "en">(() =>
    preferences.value?.targetLanguage && preferences.value.targetLanguage !== "auto"
      ? preferences.value.targetLanguage
      : /^(ai-)?zh\b/iu.test(capture.value?.language ?? "")
        ? "en"
        : "zh",
  );
  const translations = computed(() => record.value?.translations?.[language.value] ?? {});
  const highlightCount = computed(
    () => record.value?.annotations.filter((note) => note.kind === "highlight").length ?? 0,
  );
  const noteItems = computed(() =>
    showHistory.value
      ? history.value
          .flatMap((item) => item.annotations.map((note) => ({ item, note })))
          .sort((a, b) => b.note.createdAt - a.note.createdAt)
      : (record.value?.annotations
          .map((note) => ({ item: record.value!, note }))
          .slice()
          .sort((a, b) => b.note.createdAt - a.note.createdAt) ?? []),
  );
  const currentRow = computed(() => {
    const rows = capture.value?.segments;
    if (!rows || capture.value?.source.kind === "wechat") return undefined;
    let lo = 0;
    let hi = rows.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if ((rows[mid]?.startMs ?? Infinity) <= timeMs.value) lo = mid + 1;
      else hi = mid;
    }
    return rows[lo - 1]?.id;
  });
  const matchingRows = computed(() => {
    const query = search.value.trim().toLowerCase();
    return query
      ? (capture.value?.segments.filter((row) =>
          [row.text, translations.value[row.id], record.value?.polished?.[row.id]].some((value) =>
            value?.toLowerCase().includes(query),
          ),
        ) ?? [])
      : [];
  });
  const availableTemplates = computed(() =>
    listEffectiveTemplates(preferences.value).filter(
      (item) => item.source === "any" || item.source === capture.value?.source.kind,
    ),
  );
  const archiveReady = computed(() => !!capture.value && !pending.value);
  const embedUrl = computed(() => {
    const item = capture.value;
    if (!reader || !item) return "";
    if (item.source.kind === "youtube") {
      const ccLang = isChineseLangCode(item.language) ? "zh-Hans" : "en";
      return "https://api.bilibili.com/x/web-interface/nav?notidian=1&video=" + item.source.videoId + "&cc_lang_pref=" + ccLang;
    }
    if (item.source.kind === "bilibili" && item.playerCid) {
      return (
        "https://player.bilibili.com/player.html?notidian=1&autoplay=0&high_quality=1&danmaku=0&qn=80&bvid=" +
        item.source.videoId +
        "&cid=" +
        item.playerCid +
        "&page=" +
        item.source.page
      );
    }
    return "";
  });

  const resolvedReaderPalette = computed(() => {
    const prefs = preferences.value;
    const themeId = prefs?.readerTheme ?? "default";
    const def = READER_THEMES.find((t) => t.id === themeId) ?? READER_THEMES[0]!;
    const mode =
      prefs?.theme === "dark"
        ? "dark"
        : prefs?.theme === "light"
          ? "light"
          : window.matchMedia?.("(prefers-color-scheme: dark)").matches
            ? "dark"
            : "light";
    return def[mode];
  });

  let loadSequence = 0;
  let runSequence = 0;
  let currentRun: string | undefined;
  let requested = "";
  let tabDriven = false;
  let activeTab: number | undefined;
  let mediaTab: number | undefined;
  let playerTimer: ReturnType<typeof setInterval> | undefined;
  let scrollTimer: ReturnType<typeof setTimeout> | undefined;
  let feedbackTimer: ReturnType<typeof setTimeout> | undefined;
  let pollInFlight = false;
  let resumeSource: string | undefined;
  let embedSeen = 0;
  let programmaticScrollUntil = 0;
  let biliZeroStallSince = 0;
  let lastNonZeroTimeMs = 0;
  const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

  function notify(message: string) {
    feedback.value = message;
    clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(() => {
      feedback.value = "";
    }, 4_500);
  }

  function applyCustomCss(css: string) {
    const id = "notidian-custom-css";
    let tag = document.getElementById(id) as HTMLStyleElement | null;
    if (!css.trim()) {
      tag?.remove();
      return;
    }
    if (!tag) {
      tag = document.createElement("style");
      tag.id = id;
      document.head.appendChild(tag);
    }
    tag.textContent = css;
  }

  function setProperties(item: CaptureRecord) {
    exportTitle.value = item.properties?.title || item.capture.title;
    exportAuthor.value = item.properties?.author || item.capture.author;
    exportDescription.value = item.properties?.description || item.capture.description || "";
    exportPublished.value = item.properties?.published || item.capture.publishedAt || "";
    exportCreated.value = item.properties?.created || formatDate(item.updatedAt || Date.now(), "YYYY-MM-DD");
    exportTags.value = item.properties?.tags?.join(", ") || "";
  }

  async function maybeAutoDescribe(item: CaptureRecord, sequence: number) {
    if (
      item.descriptionAutogenerated ||
      item.properties?.description?.trim() ||
      item.capture.description?.trim() ||
      !configStatus.value?.hasAi ||
      !item.capture.segments.length
    ) {
      return;
    }
    try {
      const result = await askWorker({
        kind: "ai",
        sourceId: item.id,
        input: {
          task: "description",
          title: item.capture.title,
          rows: item.capture.segments.slice(0, 40),
          overviewLanguage: uiLocale.value,
        },
      });
      if (sequence !== loadSequence || result.task !== "description" || !result.text.trim()) return;
      await patch(item.id, (value) => {
        value.descriptionAutogenerated = true;
        value.properties = { ...value.properties, description: result.text.trim() };
      });
      if (record.value?.id === item.id) exportDescription.value = result.text.trim();
    } catch {
      /* Auto-description is best-effort */
    }
  }

  async function maybeAutoPolishChinese(item: CaptureRecord, sequence: number) {
    if (
      !preferences.value?.autoPolishChinese ||
      !configStatus.value?.hasAi ||
      item.capture.source.kind === "wechat" ||
      !/^(ai-)?zh\b/iu.test(item.capture.language)
    ) {
      return;
    }
    const pendingRows = item.capture.segments.filter((row) => !item.polished?.[row.id]);
    if (!pendingRows.length) return;
    const work = batches(pendingRows, 1_600, 12);
    let cursor = 0;
    const worker = async () => {
      while (cursor < work.length) {
        if (sequence !== loadSequence || record.value?.id !== item.id) return;
        const rows = work[cursor++]!;
        try {
          const result = await askWorker({
            kind: "ai",
            sourceId: item.id,
            input: { task: "polish", videoTitle: item.capture.title, rows },
          });
          if (sequence !== loadSequence || result.task !== "polish") return;
          await patch(item.id, (existing) => {
            existing.polished = {
              ...existing.polished,
              ...Object.fromEntries(result.rows.map(({ id, text }) => [id, text])),
            };
          });
        } catch {
          return;
        }
      }
    };
    await Promise.all([worker(), worker()]);
  }

  async function load(url = urlInput.value, info?: Playing, refresh = false, fromTab = false) {
    const source = parseSource(url);
    if (!source) {
      error.value = "请输入 YouTube、B 站或微信公众号链接";
      return;
    }
    requested = source.id;
    if (!refresh) tabDriven = fromTab;
    const sequence = ++loadSequence;
    stopAi();
    stopSpeaking();
    if (record.value?.id !== source.id) {
      record.value = undefined;
      timeMs.value = info?.timeMs ?? 0;
      lastNonZeroTimeMs = timeMs.value;
      biliZeroStallSince = 0;
      mediaTab = reader ? undefined : activeTab;
      embedSeen = 0;
      draft.value = undefined;
      selection.value = undefined;
      explanation.value = "";
      search.value = "";
      failedTranslationIds.value = [];
      tab.value = "transcript";
      exportTemplate.value = "";
      speed.value = 1;
      follow.value = preferences.value?.autoScroll ?? true;
    }
    pending.value = true;
    error.value = "";
    urlInput.value = source.url;
    try {
      let found: CaptureRecord | undefined;
      if (source.kind === "wechat") {
        found = refresh ? undefined : await getRecord(source.id);
        found ??= await saveCapture(await fetchArticle(source));
      } else {
        for (let attempt = 0; attempt < 50 && !found; attempt += 1) {
          if (sequence !== loadSequence) return;
          const data = await askWorker({
            kind: "capture",
            url: source.url,
            page: { tabId: mediaTab, title: info?.title, author: info?.author, refresh },
          });
          if ("record" in data) found = data.record;
          else await sleep(2_000);
        }
      }
      if (sequence !== loadSequence) return;
      if (!found) throw new Error("字幕仍在处理中，稍后再试");
      record.value = found;
      displayMode.value = found.view?.mode ?? "original";
      setProperties(found);
      await nextTick();
      if (sequence === loadSequence && rowsElement.value) {
        programmaticScrollUntil = Date.now() + 800;
        rowsElement.value.scrollTop = found.view?.scroll ?? 0;
      }
      void maybeAutoDescribe(found, sequence);
      void maybeAutoPolishChinese(found, sequence);
    } catch (exception) {
      if (sequence !== loadSequence) return;
      const saved = await getRecord(source.id).catch(() => undefined);
      if (sequence !== loadSequence) return;
      if (saved && isAllowedYouTubeCapture(saved.capture)) {
        record.value = saved;
        setProperties(saved);
        displayMode.value = saved.view?.mode ?? "original";
      }
      error.value = errorMessage(exception);
    } finally {
      if (sequence === loadSequence) pending.value = false;
    }
  }

  function applyPlaybackTime(nextTimeMs: number, isPlaying: boolean) {
    const safeTime = Math.max(0, nextTimeMs);
    // Bilibili iframe rebuffer stall guard: ignore abrupt jump to 0ms for up to 8s
    if (capture.value?.source.kind === "bilibili" && safeTime < 1_000 && lastNonZeroTimeMs > 5_000 && isPlaying) {
      if (!biliZeroStallSince) biliZeroStallSince = Date.now();
      if (Date.now() - biliZeroStallSince < 8_000) {
        playback.value = isPlaying;
        return;
      }
    }
    biliZeroStallSince = 0;
    if (safeTime >= 1_000) lastNonZeroTimeMs = safeTime;
    timeMs.value = safeTime;
    playback.value = isPlaying;
  }

  async function inspect(tabId: number) {
    return (await chrome.tabs.sendMessage(tabId, { kind: "inspect" } satisfies PlayerCommand).catch(() => undefined)) as
      | Playing
      | undefined;
  }

  async function inspectPlayback() {
    if (pollInFlight) return;
    pollInFlight = true;
    try {
      if (!reader) {
        const [current] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        activeTab = current?.id;
        if (current?.id === undefined) return;
        const extBase = chrome.runtime.getURL("");
        if (current.url && (current.url.startsWith(extBase + "reader.html") || current.url.startsWith(extBase + "options.html"))) {
          window.close();
          return;
        }
        const info = await inspect(current.id);
        const source = parseSource(info?.url || current.url || "");
        if (!source) {
          if (requested && tabDriven) {
            loadSequence += 1;
            stopAi();
            record.value = undefined;
            pending.value = false;
            requested = "";
            draft.value = undefined;
            selection.value = undefined;
            error.value = "";
          }
          return;
        }
        if (info && source.id === requested) {
          applyPlaybackTime(info.timeMs, info.playing);
        }
        mediaTab = source.id === requested || tabDriven || !requested ? current.id : undefined;
        if (source.id !== requested && (!requested || tabDriven)) void load(source.url, info, false, true);
      } else if (capture.value?.source.kind !== "wechat" && capture.value && Date.now() - embedSeen > 3_000) {
        const id = capture.value.source.id;
        const tabs = await chrome.tabs.query({
          url: [
            "https://www.youtube.com/*",
            "https://youtube.com/*",
            "https://m.youtube.com/*",
            "https://music.youtube.com/*",
            "https://www.bilibili.com/*",
          ],
        });
        mediaTab = tabs.find((candidate) => parseSource(candidate.url ?? "")?.id === id)?.id;
        const info = mediaTab === undefined ? undefined : await inspect(mediaTab);
        if (capture.value?.source.id === id && info && parseSource(info.url)?.id === id) {
          applyPlaybackTime(info.timeMs, info.playing);
        }
      }
    } catch {
      /* A navigation can close the tab while querying it. */
    } finally {
      pollInFlight = false;
    }
  }

  function onPlayerMessage(event: MessageEvent) {
    if (
      !embedUrl.value ||
      event.source !== frame.value?.contentWindow ||
      event.origin !== new URL(embedUrl.value).origin ||
      event.data?.channel !== "notidian-player" ||
      !Number.isFinite(event.data?.timeMs)
    ) {
      return;
    }
    embedSeen = Date.now();
    applyPlaybackTime(event.data.timeMs, Boolean(event.data.playing));
  }

  function command(message: PlayerCommand) {
    if (reader && frame.value?.contentWindow && embedUrl.value && (Date.now() - embedSeen < 3_000 || mediaTab === undefined)) {
      frame.value.contentWindow.postMessage({ channel: "notidian-player", command: message }, new URL(embedUrl.value).origin);
    } else if (mediaTab !== undefined) {
      void chrome.tabs.sendMessage(mediaTab, message).catch(() => undefined);
    }
  }

  function jump(startMs?: number) {
    if (startMs === undefined) return;
    lastNonZeroTimeMs = startMs;
    biliZeroStallSince = 0;
    timeMs.value = startMs;
    command({ kind: "seek", value: startMs });
  }

  function changeSpeed(event: Event) {
    speed.value = Number((event.target as HTMLSelectElement).value);
    command({ kind: "rate", value: speed.value });
  }

  async function asReader(url = capture.value?.source.url ?? "") {
    const readerUrl = chrome.runtime.getURL("reader.html") + (url ? "?url=" + encodeURIComponent(url) : "");
    if (!reader) {
      let targetTabId = activeTab;
      let targetWindowId: number | undefined;
      try {
        const [current] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if (current?.id !== undefined) {
          targetTabId = current.id;
          targetWindowId = current.windowId;
        }
      } catch {
        /* ignore */
      }
      if (targetTabId !== undefined) {
        await chrome.tabs.update(targetTabId, { url: readerUrl }).catch(() => chrome.tabs.create({ url: readerUrl }));
      } else {
        await chrome.tabs.create({ url: readerUrl });
      }
      void askWorker({ kind: "close-panel", tabId: targetTabId, windowId: targetWindowId }).catch(() => undefined);
      window.close();
      return;
    }
    void chrome.tabs.create({ url: readerUrl });
  }

  function toggleFollow() {
    follow.value = !follow.value;
    if (follow.value && currentRow.value) {
      scrollToRow(currentRow.value, "start");
    }
  }

  function openSettings(section?: string) {
    if (section) {
      void chrome.tabs.create({ url: chrome.runtime.getURL("options.html?section=" + encodeURIComponent(section)) });
    } else {
      void chrome.runtime.openOptionsPage();
    }
  }

  async function updateDisplaySetting<K extends keyof Preferences>(key: K, value: Preferences[K]) {
    const current = preferences.value ?? (await readPreferences());
    const next = { ...current, [key]: value };
    preferences.value = next;
    await savePreferences(next);
  }

  async function patch(id: string, change: (item: CaptureRecord) => void) {
    const updated = await updateRecord(id, change);
    if (record.value?.id === id) record.value = updated;
    if (showHistory.value) history.value = await listRecords();
  }

  async function showAllNotes(value: boolean) {
    showHistory.value = value;
    if (value) history.value = await listRecords();
  }

  function scrollToRow(id?: string, block: ScrollLogicalPosition = "start") {
    const container = rowsElement.value;
    if (!id || !container) return;
    const el = container.querySelector<HTMLElement>('[data-row="' + CSS.escape(id) + '"]');
    if (!el) return;
    programmaticScrollUntil = Date.now() + 900;
    if (block === "start") {
      const topOffset = el.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop - 6;
      container.scrollTo({ top: Math.max(0, topOffset), behavior: "smooth" });
      return;
    }
    el.scrollIntoView({ block, behavior: "smooth" });
  }

  function onTranscriptScroll() {
    // Auto-pause Follow playback when the user manually scrolls
    if (follow.value && Date.now() > programmaticScrollUntil) {
      follow.value = false;
    }
    storeView();
  }

  function nextMatch(step: number) {
    if (!matchingRows.value.length) return;
    follow.value = false;
    match.value = (match.value + step + matchingRows.value.length) % matchingRows.value.length;
    scrollToRow(matchingRows.value[match.value]?.id, "center");
  }

  function storeView() {
    const id = record.value?.id;
    if (!id) return;
    const view = { mode: displayMode.value, scroll: rowsElement.value?.scrollTop ?? record.value?.view?.scroll ?? 0 };
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      void updateRecord(id, (value) => {
        value.view = view;
      }).catch(() => undefined);
    }, 160);
  }

  function visibleText(row: Segment) {
    return usePolished.value ? (record.value?.polished?.[row.id] ?? row.text) : row.text;
  }

  function spans(text: string, row: Segment): TextSpan[] {
    const showMarks = preferences.value?.alwaysShowHighlights !== false;
    const marks = showMarks
      ? (record.value?.annotations.filter((note) => note.kind === "highlight" && note.segmentId === row.id && note.text) ?? [])
      : [];
    const baseRanges = marks
      .flatMap((note) => {
        const start = text.indexOf(note.text);
        return start < 0 ? [] : [{ start, end: start + note.text.length, color: note.color || "#bfdbfe", highlightId: note.id }];
      })
      .sort((a, b) => a.start - b.start);

    let consumed = 0;
    const userSpans: TextSpan[] = [];
    for (const { start, end, color, highlightId } of baseRanges) {
      if (end <= consumed) continue;
      if (start > consumed) userSpans.push({ text: text.slice(consumed, start) });
      userSpans.push({ text: text.slice(Math.max(start, consumed), end), color, highlightId });
      consumed = end;
    }
    if (consumed < text.length) userSpans.push({ text: text.slice(consumed) });

    const query = search.value.trim().toLowerCase();
    if (!query) return userSpans;

    const isActiveRow = matchingRows.value[match.value]?.id === row.id;
    const finalSpans: TextSpan[] = [];
    for (const part of userSpans) {
      const lower = part.text.toLowerCase();
      let pos = 0;
      let idx = lower.indexOf(query, pos);
      if (idx < 0) {
        finalSpans.push(part);
        continue;
      }
      while (idx >= 0) {
        if (idx > pos) finalSpans.push({ ...part, text: part.text.slice(pos, idx) });
        finalSpans.push({
          ...part,
          text: part.text.slice(idx, idx + query.length),
          searchHit: true,
          activeHit: isActiveRow,
        });
        pos = idx + query.length;
        idx = lower.indexOf(query, pos);
      }
      if (pos < part.text.length) finalSpans.push({ ...part, text: part.text.slice(pos) });
    }
    return finalSpans;
  }

  function elementOf(node: Node | null): Element | null {
    if (!node) return null;
    return node instanceof Element ? node : node.parentElement;
  }

  function readSelectionFromContainer(container: HTMLElement | null | undefined): {
    row: Segment;
    text: string;
    rect: DOMRect;
  } | null {
    if (!container || !capture.value) return null;
    const value = window.getSelection();
    const text = value?.toString().trim();
    if (!text || !value || value.rangeCount === 0) return null;
    const range = value.getRangeAt(0);
    const startEl = elementOf(range.startContainer);
    const endEl = elementOf(range.endContainer);
    if (!startEl || !endEl || (!container.contains(startEl) && !container.contains(endEl))) {
      return null;
    }
    const rowEl =
      startEl.closest<HTMLElement>("[data-row]") ??
      endEl.closest<HTMLElement>("[data-row]") ??
      elementOf(value.anchorNode)?.closest<HTMLElement>("[data-row]");
    const rowId = rowEl?.dataset.row;
    const row = capture.value.segments.find((segment) => segment.id === rowId);
    if (!row) return null;
    const clipped = text.slice(0, 1_400);
    if (highlighterMode.value) {
      selection.value = { row, text: clipped };
      void saveHighlight();
      return null;
    }
    const rect = range.getBoundingClientRect();
    explanation.value = "";
    explanationDetail.value = null;
    stopSpeaking();
    selection.value = { row, text: clipped };
    return { row, text: clipped, rect };
  }

  function readSelection(event: MouseEvent, row: Segment) {
    const value = window.getSelection();
    const text = value?.toString().trim();
    if (
      !text ||
      !(event.currentTarget instanceof HTMLElement) ||
      (!event.currentTarget.contains(value?.anchorNode ?? null) &&
        !event.currentTarget.contains(value?.focusNode ?? null))
    ) {
      return;
    }
    const clipped = text.slice(0, 1_400);
    if (highlighterMode.value) {
      selection.value = { row, text: clipped };
      void saveHighlight();
      return;
    }
    explanation.value = "";
    stopSpeaking();
    selection.value = { row, text: clipped };
  }

  function typedNotes(row: Segment) {
    return record.value?.annotations.filter((note) => note.segmentId === row.id && note.kind === "annotation") ?? [];
  }

  function rowScreenshots(row: Segment) {
    return record.value?.annotations.filter((note) => note.segmentId === row.id && Boolean(note.imageDataUrl)) ?? [];
  }

  async function cropDataUrl(
    dataUrl: string,
    rect: { x: number; y: number; width: number; height: number; dpr: number },
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const sx = Math.max(0, Math.round(rect.x * rect.dpr));
        const sy = Math.max(0, Math.round(rect.y * rect.dpr));
        const sw = Math.min(img.width - sx, Math.round(rect.width * rect.dpr));
        const sh = Math.min(img.height - sy, Math.round(rect.height * rect.dpr));
        if (sw <= 0 || sh <= 0) {
          reject(new Error("无法定位视频画面区域"));
          return;
        }
        const maxW = 960;
        const scale = sw > maxW ? maxW / sw : 1;
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(sw * scale));
        canvas.height = Math.max(1, Math.round(sh * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("无法创建截图画布"));
          return;
        }
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.84));
      };
      img.onerror = () => reject(new Error("截图解析失败"));
      img.src = dataUrl;
    });
  }

  async function captureRowScreenshot(row: Segment) {
    const item = record.value;
    if (!item || item.capture.source.kind === "wechat" || capturingRowId.value) return;
    capturingRowId.value = row.id;
    try {
      let imageDataUrl = "";
      let capturedMs = row.startMs ?? timeMs.value;

      if (reader) {
        if (row.startMs !== undefined && Math.abs(timeMs.value - row.startMs) > 4_000) {
          jump(row.startMs);
          await sleep(450);
        }
        const iframeRect = frame.value?.getBoundingClientRect();
        if (!iframeRect || iframeRect.width <= 0 || iframeRect.height <= 0) {
          throw new Error("未找到阅读器中的视频画面");
        }
        const shot = await askWorker({ kind: "capture-tab-screenshot" });
        imageDataUrl = await cropDataUrl(shot.dataUrl, {
          x: iframeRect.left,
          y: iframeRect.top,
          width: iframeRect.width,
          height: iframeRect.height,
          dpr: window.devicePixelRatio || 1,
        });
      } else {
        const targetTabId = mediaTab ?? activeTab;
        if (targetTabId === undefined) throw new Error("请先打开对应的视频页面");
        const reply = (await chrome.tabs
          .sendMessage(targetTabId, { kind: "capture-frame", seekMs: row.startMs } satisfies PlayerCommand)
          .catch(() => undefined)) as FrameCaptureReply | undefined;

        if (reply?.dataUrl) {
          imageDataUrl = reply.dataUrl;
          if (typeof reply.timeMs === "number") capturedMs = row.startMs ?? reply.timeMs;
        } else if (reply?.fallbackRect) {
          const shot = await askWorker({ kind: "capture-tab-screenshot" });
          imageDataUrl = await cropDataUrl(shot.dataUrl, reply.fallbackRect);
          if (typeof reply.timeMs === "number") capturedMs = row.startMs ?? reply.timeMs;
        } else {
          throw new Error(reply?.error || "未能截取视频画面，请刷新视频页面后重试");
        }
      }

      if (!imageDataUrl) throw new Error("截图失败");

      await patch(item.id, (value) => {
        value.annotations.push({
          id: crypto.randomUUID(),
          kind: "note",
          text: visibleText(row) || "视频截图",
          imageDataUrl,
          segmentId: row.id,
          startMs: capturedMs,
          createdAt: Date.now(),
        });
      });
      notify("已保存截图笔记");
    } catch (exception) {
      notify(errorMessage(exception));
    } finally {
      capturingRowId.value = null;
    }
  }

  function downloadScreenshot(note: Annotation) {
    if (!note.imageDataUrl) return;
    const link = document.createElement("a");
    link.href = note.imageDataUrl;
    const ts = note.startMs !== undefined ? formatTime(note.startMs).replace(/:/gu, "-") : "frame";
    link.download = `${fileStem(capture.value?.title || "screenshot")}-${ts}.jpg`;
    link.click();
  }

  function startDraft(kind: Draft["kind"], row?: Segment, quote?: string) {
    if (!capture.value) return;
    resumeSource = playback.value ? capture.value.source.id : undefined;
    if (resumeSource) command({ kind: "paused", value: true });
    draft.value = {
      kind,
      quote,
      segmentId: row?.id,
      startMs: row?.startMs ?? (capture.value.source.kind === "wechat" ? undefined : timeMs.value),
      text: kind === "note" ? quote || "" : "",
    };
  }

  function editNote(note: Annotation) {
    draft.value = { ...note };
  }

  function cancelDraft() {
    draft.value = undefined;
    if (resumeSource && capture.value?.source.id === resumeSource) command({ kind: "paused", value: false });
    resumeSource = undefined;
  }

  async function commitDraft() {
    const item = record.value;
    const entry = draft.value;
    if (!item || !entry?.text.trim()) return;
    try {
      const note: Annotation = {
        ...entry,
        text: entry.text.trim(),
        id: entry.id ?? crypto.randomUUID(),
        createdAt: Date.now(),
      };
      await patch(item.id, (value) => {
        const index = value.annotations.findIndex((other) => other.id === note.id);
        if (index === -1) value.annotations.push(note);
        else value.annotations[index] = { ...note, createdAt: value.annotations[index]?.createdAt ?? note.createdAt };
        for (const map of Object.values(value.translations)) delete map["note:" + note.id];
      });
      cancelDraft();
      notify("已保存");
    } catch (exception) {
      notify(errorMessage(exception));
    }
  }

  async function saveHighlight() {
    const item = record.value;
    const picked = selection.value;
    if (!item || !picked) return;
    try {
      await patch(item.id, (value) =>
        value.annotations.push({
          id: crypto.randomUUID(),
          kind: "highlight",
          color: noteColor.value,
          text: picked.text,
          segmentId: picked.row.id,
          startMs: picked.row.startMs,
          createdAt: Date.now(),
        }),
      );
      selection.value = undefined;
      window.getSelection()?.removeAllRanges();
      notify("已划线");
    } catch (exception) {
      notify(errorMessage(exception));
    }
  }

  async function removeHighlight(highlightId?: string) {
    const item = record.value;
    if (!item || !highlightId) return;
    await removeNote(item.id, highlightId);
    notify("已移除划线");
  }

  async function resetAnnotations() {
    const item = record.value;
    if (!item) return;
    try {
      await patch(item.id, (value) => {
        value.annotations = value.annotations.filter((n) => n.kind !== "annotation");
      });
      notify("已清除本资料的所有批注");
    } catch (exception) {
      notify(errorMessage(exception));
    }
  }

  async function removeNote(id: string, noteId: string) {
    try {
      await patch(id, (item) => {
        item.annotations = item.annotations.filter((note) => note.id !== noteId);
      });
    } catch (exception) {
      notify(errorMessage(exception));
    }
  }

  function stopAi() {
    runSequence += 1;
    busy.value = "";
    if (currentRun) void askWorker({ kind: "cancel-ai", runId: currentRun }).catch(() => undefined);
    currentRun = undefined;
  }

  function askAi(input: AiTask) {
    return askWorker({ kind: "ai", input, runId: currentRun, sourceId: record.value?.id });
  }

  async function withAi(label: string, work: (valid: () => boolean) => Promise<void>) {
    if (busy.value) return;
    const sequence = ++runSequence;
    const id = record.value?.id;
    const valid = () => sequence === runSequence && id === record.value?.id;
    currentRun = crypto.randomUUID();
    busy.value = label;
    try {
      await work(valid);
    } catch (exception) {
      if (valid()) notify(errorMessage(exception));
    } finally {
      if (valid()) {
        currentRun = undefined;
        busy.value = "";
      }
    }
  }

  function getTranslationRows(item: CaptureRecord): Segment[] {
    const extras: Segment[] = item.annotations.map((note) => ({ id: "note:" + note.id, text: note.text }));
    if (item.overview) {
      if (item.overview.summary) extras.push({ id: "overview:summary", text: item.overview.summary });
      item.overview.chapters.forEach((chapter, index) => {
        extras.push({ id: "chapter-title:" + index, text: chapter.title }, { id: "chapter-text:" + index, text: chapter.text });
      });
      item.overview.quotes.forEach((quote, index) => extras.push({ id: "quote:" + index, text: quote.text }));
    }
    return [...item.capture.segments, ...extras];
  }

  async function translate(onlyRowIds?: string[]) {
    const item = record.value;
    const target = language.value;
    if (!item) return;
    const cached = item.translations?.[target] ?? {};
    const allRows = getTranslationRows(item);
    const pendingRows = onlyRowIds?.length
      ? allRows.filter((row) => onlyRowIds.includes(row.id))
      : allRows.filter((row) => !cached[row.id]);
    const work = batches(pendingRows, 1_800, 4);
    if (!work.length) return;
    await withAi("翻译字幕与笔记", async (valid) => {
      for (const rows of work) {
        if (!valid()) return;
        try {
          const result = await askAi({
            task: "translate",
            language: target,
            videoTitle: item.capture.title,
            rows,
          });
          if (!valid() || result.task !== "translate") return;
          const translatedMap = Object.fromEntries(result.rows.map(({ id, text }) => [id, text]));
          failedTranslationIds.value = failedTranslationIds.value.filter((id) => !(id in translatedMap));
          await patch(item.id, (value) => {
            value.translations ??= {};
            value.translations[target] = { ...value.translations[target], ...translatedMap };
          });
        } catch (batchErr) {
          failedTranslationIds.value = [...new Set([...failedTranslationIds.value, ...rows.map((r) => r.id)])];
          if (onlyRowIds?.length) throw batchErr;
        }
      }
      if (valid()) notify("翻译已更新");
    });
  }

  function switchMode(mode: Mode) {
    displayMode.value = mode;
    storeView();
    if (mode !== "original") void translate();
  }

  function localized(id: string, text: string) {
    const translation = translations.value[id];
    if (!translation || displayMode.value === "original") return text;
    return displayMode.value === "translated" ? translation : text + "\n" + translation;
  }

  async function generateOverview() {
    const item = record.value;
    if (!item) return;
    await withAi("生成概览", async (valid) => {
      const result: Overview = { summary: "", chapters: [], quotes: [] };
      const userNotes = item.annotations.filter((a) => a.kind === "annotation").map((a) => a.text);
      for (const rows of batches(item.capture.segments, 18_000, 140)) {
        if (!valid()) return;
        const output = await askAi({
          task: "overview",
          title: item.properties?.title || item.capture.title,
          channelName: item.properties?.author || item.capture.author,
          videoDescription: item.properties?.description || item.capture.description,
          durationMs: item.capture.durationMs,
          overviewLanguage: uiLocale.value,
          userAnnotations: userNotes,
          rows,
        });
        if (!valid() || output.task !== "overview") return;
        result.summary = [result.summary, output.overview.summary].filter(Boolean).join("\n\n");
        result.chapters.push(...output.overview.chapters);
        result.quotes.push(...output.overview.quotes);
      }
      result.quotes.sort((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0));
      await patch(item.id, (value) => {
        value.overview = result;
        for (const map of Object.values(value.translations)) {
          for (const key of Object.keys(map)) {
            if (/^(overview|chapter-|quote:)/u.test(key)) delete map[key];
          }
        }
      });
      void askWorker({ kind: "broadcast-chapters", sourceId: item.id }).catch(() => undefined);
    });
  }

  async function polish() {
    const item = record.value;
    if (!item) return;
    await withAi("校订原文", async (valid) => {
      for (const rows of batches(item.capture.segments.filter((row) => !item.polished?.[row.id]), 1_600, 12)) {
        if (!valid()) return;
        const value = await askAi({ task: "polish", videoTitle: item.capture.title, rows });
        if (!valid() || value.task !== "polish") return;
        await patch(item.id, (existing) => {
          existing.polished = {
            ...existing.polished,
            ...Object.fromEntries(value.rows.map(({ id, text }) => [id, text])),
          };
        });
      }
    });
  }

  function contextFor(rowId?: string) {
    const rows = capture.value?.segments ?? [];
    const index = rows.findIndex((row) => row.id === rowId);
    return rows
      .slice(Math.max(0, index - 2), Math.max(0, index) + 3)
      .map((row) => row.text)
      .join("\n")
      .slice(0, 5_000);
  }

  async function explain() {
    const picked = selection.value;
    if (!picked) return;
    stopSpeaking();
    explanationMode.value = "explain";
    explanation.value = "";
    explanationDetail.value = null;
    await withAi("解释选中文本", async (valid) => {
      const result = await askAi({
        task: "explain",
        text: picked.text,
        context: contextFor(picked.row.id),
        videoTitle: capture.value?.title,
        bilingual: true,
      });
      if (valid() && result.task === "explain") {
        explanation.value = result.text;
        explanationDetail.value = result.detail;
      }
    });
  }

  function formatExplanationText(mode: Mode = displayMode.value): string {
    const detail = explanationDetail.value;
    if (!detail) return explanation.value;
    const parts: string[] = [];
    if (mode === "original") {
      const meta = [detail.phoneticOriginal, detail.posOriginal].filter(Boolean).join(" · ");
      if (meta) parts.push(meta);
      if (detail.explanationOriginal) parts.push(detail.explanationOriginal);
    } else if (mode === "translated") {
      const phonetic = detail.phoneticTranslated || detail.phoneticOriginal;
      const meta = [phonetic, detail.posTranslated].filter(Boolean).join(" · ");
      if (meta) parts.push(meta);
      if (detail.translation) parts.push(detail.translation);
      if (detail.explanationTranslated) parts.push(detail.explanationTranslated);
    } else {
      const phonetics = [detail.phoneticOriginal, detail.phoneticTranslated]
        .filter((v, idx, arr): v is string => Boolean(v) && arr.indexOf(v) === idx)
        .join(" / ");
      const pos = [detail.posOriginal, detail.posTranslated]
        .filter((v, idx, arr): v is string => Boolean(v) && arr.indexOf(v) === idx)
        .join(" · ");
      const meta = [phonetics, pos].filter(Boolean).join(" | ");
      if (meta) parts.push(meta);
      if (detail.translation) parts.push(detail.translation);
      if (detail.explanationOriginal) parts.push(detail.explanationOriginal);
      if (detail.explanationTranslated && detail.explanationTranslated !== detail.explanationOriginal) {
        parts.push(detail.explanationTranslated);
      }
    }
    return parts.join("\n") || detail.text;
  }

  async function translateSelection() {
    const picked = selection.value;
    if (!picked) return;
    stopSpeaking();
    explanationMode.value = "translate";
    explanation.value = "";
    const hasCjk = /[\u3400-\u9fff]/u.test(picked.text);
    const target: "zh" | "en" = hasCjk ? "en" : "zh";
    await withAi("翻译选中文本", async (valid) => {
      const result = await askAi({
        task: "translate",
        language: target,
        videoTitle: capture.value?.title,
        rows: [{ id: "selection", text: picked.text }],
      });
      if (valid() && result.task === "translate") {
        explanation.value = result.rows[0]?.text?.trim() ?? "";
      }
    });
  }

  function pickReadingVoice(isChinese: boolean): SpeechSynthesisVoice | null {
    const voices = window.speechSynthesis?.getVoices?.() ?? [];
    const targetPrefix = isChinese ? "zh" : "en";
    const matching = voices.filter(
      (v) => v.lang.toLowerCase().startsWith(targetPrefix) && !GIMMICK_VOICES.test(v.name),
    );
    return matching.find((v) => v.localService) ?? matching[0] ?? null;
  }

  function stopSpeaking() {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    speaking.value = false;
  }

  function speakText(text: string) {
    if (!text.trim() || !("speechSynthesis" in window)) return;
    if (speaking.value) {
      stopSpeaking();
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const isChinese = /[\u3400-\u9fff]/u.test(text);
    utterance.lang = isChinese ? "zh-CN" : "en-US";
    const voice = pickReadingVoice(isChinese);
    if (voice) utterance.voice = voice;
    utterance.onend = () => {
      speaking.value = false;
    };
    utterance.onerror = () => {
      speaking.value = false;
    };
    speaking.value = true;
    window.speechSynthesis.speak(utterance);
  }

  async function refineDraft() {
    const entry = draft.value;
    if (!entry?.text.trim()) return;
    const previous = entry.text;
    await withAi("润色草稿", async (valid) => {
      const result = await askAi({
        task: "note",
        mode: "refine",
        videoTitle: capture.value?.title,
        text: previous,
        context: contextFor(entry.segmentId),
      });
      if (valid() && result.task === "note" && draft.value === entry && draft.value.text === previous) {
        draft.value.text = result.text;
      }
    });
  }

  async function quickNoteAtCurrentTime() {
    const item = record.value;
    if (!item || item.capture.source.kind === "wechat" || !item.capture.segments.length) return;
    const targetMs = Math.max(0, Math.round(timeMs.value - 2_000));
    const segments = item.capture.segments;
    let idx = 0;
    for (let i = 0; i < segments.length; i += 1) {
      if ((segments[i]?.startMs ?? Infinity) <= targetMs) idx = i;
      else break;
    }
    const row = segments[idx];
    if (!row) return;
    const text = visibleText(row).trim();
    if (!text) return;
    await patch(item.id, (value) => {
      value.annotations.push({
        id: crypto.randomUUID(),
        kind: "note",
        text,
        segmentId: row.id,
        startMs: row.startMs ?? targetMs,
        createdAt: Date.now(),
      });
    });
    notify("已识别字幕并添加到笔记");
  }

  async function askAboutNote(rawQuestion: string): Promise<boolean> {
    const question = rawQuestion.trim();
    const item = record.value;
    if (!question || !item) return false;
    const startMs = item.capture.source.kind === "wechat" ? undefined : timeMs.value;

    if (!configStatus.value?.hasAi) {
      await patch(item.id, (value) => {
        value.annotations.push({
          id: crypto.randomUUID(),
          kind: "note",
          text: question,
          startMs,
          createdAt: Date.now(),
        });
      });
      notify("已保存");
      return true;
    }

    let saved = false;
    await withAi("回答提问", async (valid) => {
      const overviewBlock = item.overview
        ? [
            item.overview.summary,
            ...item.overview.chapters.map((c) => `${c.title}: ${c.text}`),
          ]
            .filter(Boolean)
            .join("\n")
        : "";
      const notesBlock = item.annotations
        .slice(-20)
        .map((n) => n.text)
        .join("\n");
      const transcriptBlock = item.capture.segments
        .map((s) => (s.startMs !== undefined ? `[${formatTime(s.startMs)}] ` : "") + visibleText(s))
        .join("\n");
      const content = [
        overviewBlock && `Overview:\n${overviewBlock}`,
        notesBlock && `Notes:\n${notesBlock}`,
        `Transcript:\n${transcriptBlock}`,
      ]
        .filter(Boolean)
        .join("\n\n")
        .slice(0, 14_000);

      const promptText =
        `Answer the user's question concisely and accurately based strictly on the provided source content. ` +
        `Reply in the same language as the question.\n\nQuestion: ${question}`;

      const result = await askAi({
        task: "custom-prompt",
        promptName: "笔记问答",
        promptText,
        title: item.properties?.title || item.capture.title,
        content,
      });
      if (!valid() || result.task !== "custom-prompt" || !result.text.trim()) return;
      await patch(item.id, (value) => {
        value.annotations.push({
          id: crypto.randomUUID(),
          kind: "note",
          quote: question,
          text: result.text.trim(),
          startMs,
          createdAt: Date.now(),
        });
      });
      notify("已回答并存为笔记");
      saved = true;
    });
    return saved;
  }

  async function saveProperties(closeAfter = false) {
    const id = record.value?.id;
    if (!id) return;
    try {
      await patch(id, (value) => {
        value.properties = {
          title: exportTitle.value,
          author: exportAuthor.value,
          description: exportDescription.value,
          published: exportPublished.value,
          created: exportCreated.value,
          tags: exportTags.value
            .split(/[,，]/u)
            .map((entry) => entry.trim())
            .filter(Boolean),
        };
      });
      if (closeAfter) propertyOpen.value = false;
      notify("属性已保存");
    } catch (exception) {
      notify(errorMessage(exception));
    }
  }

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      notify("已复制");
    } catch (exception) {
      notify(errorMessage(exception));
    }
  }

  async function copyTranscript() {
    const item = record.value;
    if (!item) return;
    const lines = item.capture.segments.map((row) => {
      const ts = row.startMs !== undefined ? `[${formatTime(row.startMs)}] ` : "";
      const primaryText = visibleText(row);
      const trans = translations.value[row.id];
      const text =
        displayMode.value === "translated" && trans
          ? trans
          : displayMode.value === "bilingual" && trans
            ? `${primaryText}\n${trans}`
            : primaryText;
      return ts + text;
    });
    await copyText(lines.join("\n"));
  }

  function downloadTranscriptTxt() {
    const item = record.value;
    if (!item) return;
    const lines = item.capture.segments.map((row) => {
      const ts = row.startMs !== undefined ? `[${formatTime(row.startMs)}] ` : "";
      return ts + visibleText(row);
    });
    download(fileStem(item.properties?.title || item.capture.title) + ".txt", lines.join("\n") + "\n", "text/plain;charset=utf-8");
    notify("已导出");
  }

  async function exportTo(target: "clipboard" | "file" | "obsidian" | "notion") {
    const item = record.value;
    if (!item) return;
    const settings = preferences.value;
    const title = item.properties?.title || item.capture.title;
    const selectedNoteTemplate = availableTemplates.value.find((entry) => entry.id === exportTemplate.value);
    const localizedOverview = item.overview
      ? {
          summary: localized("overview:summary", item.overview.summary),
          chapters: item.overview.chapters.map((chapter, index) => ({
            ...chapter,
            title: localized("chapter-title:" + index, chapter.title),
            text: localized("chapter-text:" + index, chapter.text),
          })),
          quotes: item.overview.quotes.map((quote, index) => ({ ...quote, text: localized("quote:" + index, quote.text) })),
        }
      : undefined;

    const rawTemplateBody = selectedNoteTemplate?.body || settings?.template || "";
    const promptVars = extractPromptVariables(rawTemplateBody);
    const promptValues: Record<string, string> = {};
    if (promptVars.length) {
      const joined = item.capture.segments.map((s) => visibleText(s)).join("\n");
      for (const promptName of promptVars) {
        try {
          const res = await askWorker({
            kind: "ai",
            sourceId: item.id,
            input: { task: "custom-prompt", promptName, promptText: promptName, title, content: joined },
          });
          if (res.task === "custom-prompt") promptValues[promptName] = res.text;
        } catch {
          promptValues[promptName] = "";
        }
      }
    }

    const exportCapture = {
      ...item.capture,
      segments: item.capture.segments.map((row) => ({ ...row, text: visibleText(row) })),
    };
    const exportOpts = {
      includeTranscript: includeTranscript.value,
      properties: item.properties,
      annotations: item.annotations.map((note) => ({ ...note, text: localized("note:" + note.id, note.text) })),
      overview: localizedOverview,
      noteTemplate: selectedNoteTemplate,
      template: selectedNoteTemplate ? undefined : settings?.template,
      translations: translations.value,
      view: displayMode.value,
      locale: uiLocale.value,
      highlightBehavior: settings?.highlightBehavior ?? "inline",
      promptValues,
    };

    const markdown = renderCaptureMarkdown(exportCapture, exportOpts);
    const stem = renderNoteFileName(exportCapture, exportOpts);
    const name = stem + ".md";
    try {
      if (target === "file") download(name, markdown, "text/markdown;charset=utf-8");
      if (target === "clipboard") await navigator.clipboard.writeText(markdown);
      if (target === "notion") {
        const videoUrl = item.capture.source.kind !== "wechat" ? item.capture.source.url : undefined;
        const result = await askWorker({ kind: "notion", title, markdown, embedUrl: videoUrl });
        if (result.url) await chrome.tabs.create({ url: result.url });
      }
      if (target === "obsidian") {
        const folderBase = selectedNoteTemplate?.path?.trim() || settings?.obsidianFolder || "";
        const folders = folderBase
          .split(/[\\/]/u)
          .filter((part) => part.trim() && part !== ".." && part !== ".")
          .map(fileStem);
        const vault = selectedNoteTemplate?.vault?.trim() || settings?.obsidianVault || "";
        await navigator.clipboard.writeText(markdown);
        location.href = makeObsidianUri([...folders, name].join("/"), vault, settings?.obsidianSilent ?? false);
      }
      exportOpen.value = false;
      notify(target === "obsidian" ? "已请求打开 Obsidian" : "已导出");
    } catch (exception) {
      notify(errorMessage(exception));
    }
  }

  function quickSyncOrToggle() {
    const defaultTarget = preferences.value?.defaultSyncTarget ?? "ask";
    if (defaultTarget === "obsidian" && configStatus.value?.hasObsidian) {
      void exportTo("obsidian");
      return;
    }
    if (defaultTarget === "notion" && configStatus.value?.hasNotion) {
      void exportTo("notion");
      return;
    }
    exportOpen.value = !exportOpen.value;
    propertyOpen.value = false;
  }

  async function dismissTask(id: string) {
    interruptedTasks.value = interruptedTasks.value.filter((t) => t.id !== id);
    await askWorker({ kind: "dismiss-task", id }).catch(() => undefined);
  }

  function onNotesUpdated(message: { kind?: string; sourceId?: string }) {
    if (
      (message.kind !== "notes-updated" && message.kind !== "overview-updated") ||
      message.sourceId !== record.value?.id ||
      !message.sourceId
    ) {
      return;
    }
    const id = message.sourceId;
    void getRecord(id).then((updated) => {
      if (updated && record.value?.id === id) record.value = updated;
    });
  }

  function refreshSettings() {
    void readPreferences().then((value) => {
      preferences.value = value;
      applyCustomCss(value.customCss);
    });
    void askWorker({ kind: "check-config" })
      .then((res) => {
        configStatus.value = res;
      })
      .catch(() => undefined);
  }

  watch(currentRow, (id) => {
    if (follow.value && tab.value === "transcript") {
      scrollToRow(id, "start");
    }
  });
  watch(search, () => {
    match.value = 0;
    if (search.value) {
      follow.value = false;
      scrollToRow(matchingRows.value[0]?.id, "center");
    }
  });
  watch(tab, (nextTab) => {
    // Lazy auto-trigger Overview on first visit when AI is configured
    if (nextTab === "overview" && record.value && !record.value.overview && !busy.value && configStatus.value?.hasAi) {
      void generateOverview();
    }
  });

  onMounted(() => {
    refreshSettings();
    chrome.storage.onChanged.addListener(refreshSettings);
    chrome.runtime.onMessage.addListener(onNotesUpdated);
    window.addEventListener("message", onPlayerMessage);
    void askWorker({ kind: "list-tasks" })
      .then((res) => {
        interruptedTasks.value = res.tasks.filter((t) => t.status === "interrupted");
      })
      .catch(() => undefined);
    if (reader) {
      const initial = new URLSearchParams(location.search).get("url");
      if (initial) void load(initial);
    }
    playerTimer = setInterval(() => {
      void inspectPlayback();
    }, 600);
    void inspectPlayback();
  });

  onUnmounted(() => {
    loadSequence += 1;
    stopAi();
    stopSpeaking();
    clearInterval(playerTimer);
    clearTimeout(scrollTimer);
    clearTimeout(feedbackTimer);
    chrome.storage.onChanged.removeListener(refreshSettings);
    chrome.runtime.onMessage.removeListener(onNotesUpdated);
    window.removeEventListener("message", onPlayerMessage);
  });

  return {
    record,
    preferences,
    configStatus,
    interruptedTasks,
    capture,
    overview,
    urlInput,
    pending,
    error,
    feedback,
    tab,
    displayMode,
    showHistory,
    usePolished,
    follow,
    highlighterMode,
    displayPopoverOpen,
    speaking,
    highlightCount,
    timeMs,
    speed,
    search,
    match,
    explanation,
    explanationDetail,
    explanationMode,
    selection,
    draft,
    busy,
    capturingRowId,
    failedTranslationIds,
    includeTranscript,
    exportOpen,
    exportTemplate,
    availableTemplates,
    propertyOpen,
    exportTitle,
    exportAuthor,
    exportDescription,
    exportPublished,
    exportCreated,
    exportTags,
    noteColor,
    frame,
    rowsElement,
    noteItems,
    currentRow,
    matchingRows,
    archiveReady,
    embedUrl,
    translations,
    resolvedReaderPalette,
    load,
    jump,
    changeSpeed,
    asReader,
    toggleFollow,
    openSettings,
    updateDisplaySetting,
    showAllNotes,
    nextMatch,
    onTranscriptScroll,
    storeView,
    visibleText,
    spans,
    readSelection,
    readSelectionFromContainer,
    typedNotes,
    rowScreenshots,
    captureRowScreenshot,
    downloadScreenshot,
    startDraft,
    editNote,
    cancelDraft,
    commitDraft,
    saveHighlight,
    removeHighlight,
    resetAnnotations,
    removeNote,
    stopAi,
    translate,
    switchMode,
    localized,
    generateOverview,
    polish,
    explain,
    formatExplanationText,
    translateSelection,
    speakText,
    stopSpeaking,
    refineDraft,
    quickNoteAtCurrentTime,
    askAboutNote,
    saveProperties,
    copyText,
    copyTranscript,
    downloadTranscriptTxt,
    exportTo,
    quickSyncOrToggle,
    dismissTask,
    sourceLink,
    formatTime,
  };
}
