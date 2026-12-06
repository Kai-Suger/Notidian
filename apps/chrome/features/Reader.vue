<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { buildChapterTimeline, findActiveChapter, parseSource, summarizeOneSentence } from "@notidian/core";
import type { ChapterSpan } from "@notidian/core";
import { READER_THEMES } from "../adapters/storage";
import { interfaceLocale, translateInterface } from "./language";
import { useNotebook } from "./useNotebook";
import UiIcon from "./UiIcon.vue";

const {
  record,
  preferences,
  configStatus,
  capture,
  overview,
  urlInput,
  pending,
  error,
  feedback,
  displayMode,
  follow,
  highlighterMode,
  displayPopoverOpen,
  speaking,
  highlightCount,
  timeMs,
  speed,
  explanation,
  explanationDetail,
  selection,
  draft,
  busy,
  capturingRowId,
  exportOpen,
  frame,
  rowsElement,
  currentRow,
  embedUrl,
  translations,
  resolvedReaderPalette,
  load,
  jump,
  toggleFollow,
  openSettings,
  updateDisplaySetting,
  onTranscriptScroll,
  visibleText,
  spans,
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
  removeNote,
  stopAi,
  switchMode,
  generateOverview,
  explain,
  formatExplanationText,
  speakText,
  copyText,
  refineDraft,
  quickNoteAtCurrentTime,
  exportTo,
  formatTime,
} = useNotebook("reader");

const t = (label: string) => translateInterface(label, preferences.value?.interfaceLanguage);
const locale = computed(() => interfaceLocale(preferences.value?.interfaceLanguage));
const exportPopoverOpen = ref(false);
const explainModalOpen = ref(false);
const fabPosition = ref<{ x: number; y: number } | null>(null);
const selectionAnchor = ref<{ cx: number; top: number; bottom: number } | null>(null);
const chapterTrackEl = ref<HTMLElement>();

const explainPopoverStyle = computed(() => {
  const anchor = selectionAnchor.value;
  const maxWidth = Math.min(380, window.innerWidth - 24);
  if (!anchor) return { left: "24px", top: "80px", width: maxWidth + "px" };
  const left = Math.min(Math.max(12, anchor.cx - maxWidth / 2), Math.max(12, window.innerWidth - maxWidth - 12));
  const spaceBelow = window.innerHeight - anchor.bottom - 12;
  if (spaceBelow < 220 && anchor.top > spaceBelow) {
    return {
      left: left + "px",
      bottom: Math.max(12, window.innerHeight - anchor.top + 8) + "px",
      width: maxWidth + "px",
    };
  }
  return {
    left: left + "px",
    top: Math.min(window.innerHeight - 150, anchor.bottom + 8) + "px",
    width: maxWidth + "px",
  };
});
const hoveredChapter = ref<{ span: ChapterSpan; targetMs: number; leftPx: number; bottomPx: number } | null>(null);

const chapterDurationMs = computed(() => {
  const item = capture.value;
  if (!item) return 0;
  const lastSeg = item.segments.at(-1);
  return item.durationMs ?? lastSeg?.endMs ?? lastSeg?.startMs ?? 0;
});

const chapterSpans = computed(() =>
  buildChapterTimeline(overview.value?.chapters, chapterDurationMs.value, locale.value === "en" ? "Intro" : "开场"),
);

const activeChapter = computed(() => findActiveChapter(chapterSpans.value, timeMs.value));

const autoChapterSources = new Set<string>();
watch(
  [
    () => record.value?.id,
    () => Boolean(embedUrl.value),
    () => Boolean(overview.value?.chapters?.length),
    () => preferences.value?.showVideoChapterBar !== false,
    () => Boolean(configStatus.value?.hasAi),
  ],
  ([id, hasVideo, hasChapters, showBar, hasAi]) => {
    if (!id || !hasVideo || hasChapters || !showBar || !hasAi || busy.value) return;
    if (autoChapterSources.has(id)) return;
    autoChapterSources.add(id);
    void generateOverview();
  },
  { immediate: true },
);

const playheadPct = computed(() => {
  const total = chapterSpans.value.at(-1)?.endMs || chapterDurationMs.value || 1;
  return Math.max(0, Math.min(100, (timeMs.value / total) * 100));
});

function chapterFillPct(span: ChapterSpan): number {
  const dur = Math.max(1, span.endMs - span.startMs);
  if (timeMs.value <= span.startMs) return 0;
  if (timeMs.value >= span.endMs) return 100;
  return ((timeMs.value - span.startMs) / dur) * 100;
}

function resolveChapterPointer(event: MouseEvent) {
  const el = chapterTrackEl.value;
  if (!el || !chapterSpans.value.length) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0) return null;
  const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
  const total = chapterSpans.value.at(-1)?.endMs || chapterDurationMs.value || 1;
  const targetMs = Math.round(ratio * total);
  let span = chapterSpans.value.at(-1)!;
  for (const item of chapterSpans.value) {
    if (targetMs < item.endMs) {
      span = item;
      break;
    }
  }
  const tipWidth = Math.min(280, Math.max(200, window.innerWidth - 24));
  const pointerX = rect.left + ratio * rect.width;
  const minLeft = Math.max(12, rect.left);
  const maxLeft = Math.min(window.innerWidth - tipWidth - 12, rect.right - tipWidth);
  const leftPx = maxLeft >= minLeft
    ? Math.max(minLeft, Math.min(maxLeft, pointerX - tipWidth / 2))
    : Math.max(12, Math.min(window.innerWidth - tipWidth - 12, pointerX - tipWidth / 2));
  const bottomPx = Math.max(12, window.innerHeight - rect.top + 12);
  return { span, targetMs, leftPx: Math.round(leftPx), bottomPx: Math.round(bottomPx) };
}

function onChapterMove(event: MouseEvent) {
  hoveredChapter.value = resolveChapterPointer(event);
}

function onChapterClick(event: MouseEvent) {
  const hit = resolveChapterPointer(event);
  if (hit) jump(hit.targetMs);
}

const SPEED_STEPS = [0.75, 1, 1.25, 1.5, 2];

const colWidthPercent = computed(() => {
  const measure = preferences.value?.measure ?? 70;
  // Map measure (36..95) smoothly to 52%..86% of the 66.67vw column (default ~66.67%)
  const pct = Math.min(88, Math.max(52, 52 + ((measure - 36) / (95 - 36)) * 34));
  return pct.toFixed(2) + "%";
});

const readerStyle = computed(() => ({
  "--reader-bg": resolvedReaderPalette.value.bg,
  "--reader-fg": resolvedReaderPalette.value.fg,
  "--reader-muted": resolvedReaderPalette.value.muted,
  "--reader-link": resolvedReaderPalette.value.link,
  "--reader-accent": preferences.value?.accent ?? "#3b82f6",
  "--reader-font-size": (preferences.value?.fontSize ?? 15) + "px",
  "--reader-line-height": String(preferences.value?.lineHeight ?? 1.7),
  "--reader-col-width": colWidthPercent.value,
}));

const sourceDomain = computed(() => {
  const url = capture.value?.source.url;
  if (!url) return "";
  try {
    return new URL(url).hostname.replace(/^www\./u, "");
  } catch {
    return "";
  }
});

const isTranslated = computed(() => displayMode.value !== "original");

function toggleTranslation() {
  switchMode(isTranslated.value ? "original" : "bilingual");
}

function cycleSpeed() {
  const idx = SPEED_STEPS.indexOf(speed.value);
  const next = SPEED_STEPS[(idx + 1) % SPEED_STEPS.length] ?? 1;
  speed.value = next;
  // Send rate command to embed player via synthetic select event or direct frame message
  if (frame.value?.contentWindow && embedUrl.value) {
    frame.value.contentWindow.postMessage(
      { channel: "notidian-player", command: { kind: "rate", value: next } },
      new URL(embedUrl.value).origin,
    );
  }
}

function onLandingPaste(event: ClipboardEvent) {
  const pasted = event.clipboardData?.getData("text")?.trim() ?? "";
  if (pasted && parseSource(pasted)) {
    event.preventDefault();
    urlInput.value = pasted;
    void load(pasted);
  }
}

function onHeadWheel(event: WheelEvent) {
  if (rowsElement.value) {
    rowsElement.value.scrollTop += event.deltaY;
  }
}

function onRowClick(event: MouseEvent, startMs?: number) {
  if (startMs === undefined) return;
  if (window.getSelection()?.toString().trim()) return;
  if (event.target instanceof Element && event.target.closest("button, a, mark.reader-mark")) return;
  jump(startMs);
}

function onDocumentMouseUp(event: MouseEvent) {
  if (!rowsElement.value) return;
  if (event.target instanceof Element && event.target.closest(".reader-explain-fab, .reader-explain-popover")) return;
  const hit = readSelectionFromContainer(rowsElement.value);
  if (!hit || (!hit.rect.width && !hit.rect.height)) {
    fabPosition.value = null;
    return;
  }
  explainModalOpen.value = false;
  const cx = hit.rect.left + hit.rect.width / 2;
  selectionAnchor.value = { cx, top: hit.rect.top, bottom: hit.rect.bottom };
  const halfWidth = 72;
  const x = Math.min(window.innerWidth - halfWidth, Math.max(halfWidth, cx));
  const y = hit.rect.bottom + 54 > window.innerHeight ? Math.max(12, hit.rect.top - 44) : hit.rect.bottom + 8;
  fabPosition.value = { x, y };
}

async function triggerExplain() {
  fabPosition.value = null;
  explainModalOpen.value = true;
  await explain();
}

function saveExplanationAsNote() {
  const resultText = formatExplanationText();
  if (!selection.value || !resultText) return;
  const picked = selection.value;
  explainModalOpen.value = false;
  fabPosition.value = null;
  selectionAnchor.value = null;
  selection.value = undefined;
  explanation.value = "";
  explanationDetail.value = null;
  startDraft("note", picked.row, picked.text);
  if (draft.value) draft.value.text = resultText;
}

function closeExplainPopover() {
  explainModalOpen.value = false;
  fabPosition.value = null;
  selectionAnchor.value = null;
  selection.value = undefined;
  explanation.value = "";
  explanationDetail.value = null;
}

function triggerSelectionHighlight() {
  fabPosition.value = null;
  selectionAnchor.value = null;
  void saveHighlight();
}

function closeAllPopovers(event?: Event) {
  const target = event?.target;
  if (target instanceof Element) {
    if (target.closest(".reader-toolbar, .reader-popover, .reader-sync-menu, .reader-dock, .reader-explain-fab, .reader-explain-popover")) {
      return;
    }
  }
  exportPopoverOpen.value = false;
  displayPopoverOpen.value = false;
  exportOpen.value = false;
  fabPosition.value = null;
  if (explainModalOpen.value) closeExplainPopover();
}

function onKeyDown(event: KeyboardEvent) {
  if (event.key === "Escape") {
    exportPopoverOpen.value = false;
    displayPopoverOpen.value = false;
    exportOpen.value = false;
    fabPosition.value = null;
    if (explainModalOpen.value) {
      closeExplainPopover();
    } else if (draft.value) {
      cancelDraft();
    }
  }
}

function goHome() {
  record.value = undefined;
  urlInput.value = "";
  error.value = "";
  const url = new URL(location.href);
  url.search = "";
  history.replaceState(null, "", url.href);
}

onMounted(() => {
  window.addEventListener("pointerdown", closeAllPopovers);
  window.addEventListener("keydown", onKeyDown);
  document.addEventListener("mouseup", onDocumentMouseUp);
});
onUnmounted(() => {
  window.removeEventListener("pointerdown", closeAllPopovers);
  window.removeEventListener("keydown", onKeyDown);
  document.removeEventListener("mouseup", onDocumentMouseUp);
});
</script>

<template>
  <div
    class="reader-root"
    :class="{
      'following-playback': follow && capture?.source.kind !== 'wechat',
      'highlight-armed': highlighterMode,
    }"
    :data-theme="preferences?.theme ?? 'system'"
    :data-font="preferences?.fontFamily ?? 'sans'"
    :style="readerStyle"
    :lang="locale"
  >
    <!-- Fixed top-right 4-item toolbar (Highlighter / Link-Export / Aa / Brand Logo) -->
    <header class="reader-toolbar">
      <div class="reader-toolbar-actions">
        <button
          class="reader-tool-btn"
          :class="{ active: highlighterMode }"
          type="button"
          :aria-pressed="highlighterMode"
          :title="t('划线模式')"
          @click="highlighterMode = !highlighterMode; exportPopoverOpen = false; displayPopoverOpen = false"
        >
          <UiIcon name="highlighter" />
        </button>

        <button
          class="reader-tool-btn"
          :class="{ active: exportPopoverOpen }"
          type="button"
          :title="t('导出')"
          @click="exportPopoverOpen = !exportPopoverOpen; displayPopoverOpen = false"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
            <path d="M10 14a5 5 0 0 0 7.1 0l3-3a5 5 0 0 0-7.1-7.1l-1.7 1.7M14 10a5 5 0 0 0-7.1 0l-3 3a5 5 0 0 0 7.1 7.1l1.7-1.7" />
          </svg>
        </button>

        <button
          class="reader-tool-btn"
          :class="{ active: displayPopoverOpen }"
          type="button"
          :title="t('显示设置')"
          @click="displayPopoverOpen = !displayPopoverOpen; exportPopoverOpen = false"
        >
          Aa
        </button>

        <button class="reader-tool-logo-btn" type="button" title="Notidian" @click="goHome()">
          <img class="reader-tool-logo" src="/icon-128.png" alt="Notidian">
        </button>
      </div>

      <!-- Export popover -->
      <div v-if="exportPopoverOpen" class="reader-popover">
        <button class="reader-popover-item" type="button" :disabled="!capture" @click="exportPopoverOpen = false; exportTo('clipboard')">
          {{ t("复制 Markdown") }}
        </button>
        <button class="reader-popover-item" type="button" :disabled="!capture" @click="exportPopoverOpen = false; exportTo('file')">
          {{ t("下载 Markdown") }}
        </button>
      </div>

      <!-- Display settings popover (exact original Notidian Aa layout) -->
      <div v-if="displayPopoverOpen && preferences" class="reader-popover">
        <div class="reader-seg-row">
          <button class="reader-seg-btn" type="button" :title="t('字号') + ' −'" @click="updateDisplaySetting('fontSize', Math.max(12, preferences.fontSize - 1))">－</button>
          <button class="reader-seg-btn" type="button" :title="t('字号') + ' +'" @click="updateDisplaySetting('fontSize', Math.min(24, preferences.fontSize + 1))">＋</button>
        </div>
        <div class="reader-seg-row">
          <button class="reader-seg-btn" type="button" :title="t('阅读宽度') + ' −'" @click="updateDisplaySetting('measure', Math.max(36, preferences.measure - 6))">→←</button>
          <button class="reader-seg-btn" type="button" :title="t('阅读宽度') + ' +'" @click="updateDisplaySetting('measure', Math.min(95, preferences.measure + 6))">←→</button>
        </div>
        <div class="reader-seg-row">
          <button class="reader-seg-btn" type="button" :title="t('行高') + ' −'" @click="updateDisplaySetting('lineHeight', Math.max(1.2, Number((preferences.lineHeight - 0.1).toFixed(2))))">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 6h16M4 11h16M4 16h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
          </button>
          <button class="reader-seg-btn" type="button" :title="t('行高') + ' +'" @click="updateDisplaySetting('lineHeight', Math.min(2.4, Number((preferences.lineHeight + 0.1).toFixed(2))))">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 4h16M4 10h16M4 16h16M4 22h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
          </button>
        </div>
        <select class="reader-popover-select" :value="preferences.theme" @change="updateDisplaySetting('theme', ($event.target as HTMLSelectElement).value as 'system' | 'light' | 'dark')">
          <option value="system">{{ t("自动") }}</option>
          <option value="light">{{ t("浅色") }}</option>
          <option value="dark">{{ t("深色") }}</option>
        </select>
        <select class="reader-popover-select" :value="preferences.readerTheme" @change="updateDisplaySetting('readerTheme', ($event.target as HTMLSelectElement).value as any)">
          <option v-for="item in READER_THEMES" :key="item.id" :value="item.id">
            {{ locale === "en" ? item.name.en : item.name.zh }}
          </option>
        </select>
        <select class="reader-popover-select" :value="preferences.fontFamily" @change="updateDisplaySetting('fontFamily', ($event.target as HTMLSelectElement).value as 'sans' | 'serif')">
          <option value="sans">{{ t("无衬线") }}</option>
          <option value="serif">{{ t("衬线") }}</option>
        </select>
        <button class="reader-popover-item" type="button" @click="displayPopoverOpen = false; openSettings('reader')">
          {{ t("设置") }}
        </button>
      </div>
    </header>

    <main>
      <!-- Landing URL entry state -->
      <section v-if="!capture" class="reader-url-state">
        <div class="reader-url-brand">
          <img class="reader-url-brand-logo" src="/logo-256.png" alt="Notidian">
          <span class="reader-url-brand-name">Notidian</span>
        </div>
        <form class="reader-url-form" @submit.prevent="load()">
          <input
            v-model="urlInput"
            class="reader-url-input"
            type="text"
            autocomplete="off"
            spellcheck="false"
            :placeholder="t('YouTube、B 站或微信公众号链接')"
            @paste="onLandingPaste"
          >
        </form>
        <p v-if="pending" class="muted">{{ t("正在读取资料…") }}</p>
        <p v-if="error" class="reader-url-error">{{ t(error) }}</p>
      </section>

      <!-- Centered Vertical Reading State (no top nav bar, video centered above scrolling transcript) -->
      <article
        v-else
        class="read-state"
        :class="{ 'article-mode': capture.source.kind === 'wechat' }"
      >
        <div class="read-head" @wheel.passive="onHeadWheel">
          <h1 class="read-title">{{ record?.properties?.title || capture.title }}</h1>
          <p class="read-meta">
            <span v-if="record?.properties?.author || capture.author">{{ record?.properties?.author || capture.author }}</span>
            <span v-if="(record?.properties?.author || capture.author) && (record?.properties?.published || capture.publishedAt)">·</span>
            <span v-if="record?.properties?.published || capture.publishedAt">{{ record?.properties?.published || capture.publishedAt }}</span>
            <span v-if="sourceDomain">·</span>
            <a v-if="sourceDomain" :href="capture.source.url" target="_blank" rel="noreferrer">{{ sourceDomain }}</a>
            <span>·</span>
            <span class="read-meta-highlights">{{ highlightCount }} {{ locale === "en" ? "highlights" : "处高亮" }}</span>
          </p>

          <div v-if="embedUrl" class="read-player">
            <iframe
              ref="frame"
              :key="embedUrl"
              :src="embedUrl"
              :title="t('视频播放器')"
              allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
              allowfullscreen
            ></iframe>
            <button
              type="button"
              class="read-player-note-btn"
              :title="t('自动识别当前播放字幕并添加到笔记')"
              @click="quickNoteAtCurrentTime()"
            >
              <UiIcon name="highlighter" />
              <span>{{ t("笔记") }}</span>
            </button>
          </div>

          <!-- Multi-color Chapter Timeline Slider directly below video player -->
          <div v-if="embedUrl && preferences?.showVideoChapterBar !== false" class="reader-chapters">
            <template v-if="chapterSpans.length">
              <div class="reader-chapters-head">
                <div class="reader-chapters-active">
                  <span class="reader-chapters-dot" :style="{ backgroundColor: activeChapter?.color || 'var(--reader-accent)' }"></span>
                  <span class="reader-chapters-title">
                    {{ activeChapter ? activeChapter.title : t("章节概览") }}
                  </span>
                  <span class="reader-chapters-count">{{ chapterSpans.filter((s) => !s.isIntro).length || chapterSpans.length }} {{ locale === "en" ? "chapters" : "章节" }}</span>
                </div>
              </div>
              <div
                class="reader-chapters-track-wrap"
                @mousemove="onChapterMove"
                @mouseleave="hoveredChapter = null"
                @click="onChapterClick"
              >
                <div
                  v-if="hoveredChapter"
                  class="reader-chapters-tooltip"
                  :style="{ left: hoveredChapter.leftPx + 'px', bottom: hoveredChapter.bottomPx + 'px' }"
                >
                  <div class="reader-chapters-tip-range">
                    <span class="reader-chapters-dot" :style="{ backgroundColor: hoveredChapter.span.color }"></span>
                    <span>{{ formatTime(hoveredChapter.span.startMs) }} – {{ formatTime(hoveredChapter.span.endMs) }}</span>
                  </div>
                  <p class="reader-chapters-tip-title">{{ hoveredChapter.span.title }}</p>
                  <p v-if="summarizeOneSentence(hoveredChapter.span.text)" class="reader-chapters-tip-desc">{{ summarizeOneSentence(hoveredChapter.span.text) }}</p>
                </div>
                <div ref="chapterTrackEl" class="reader-chapters-track">
                  <div
                    v-for="span in chapterSpans"
                    :key="span.index"
                    class="reader-chapters-seg"
                    :class="{
                      active: activeChapter?.index === span.index,
                      hovered: hoveredChapter?.span.index === span.index,
                    }"
                    :style="{ flexGrow: Math.max(0.5, span.widthPct), flexBasis: '0%' }"
                  >
                    <div class="reader-chapters-seg-bg" :style="{ backgroundColor: span.color }"></div>
                    <div class="reader-chapters-seg-fill" :style="{ backgroundColor: span.color, width: chapterFillPct(span) + '%' }"></div>
                  </div>
                  <div class="reader-chapters-playhead" :style="{ left: playheadPct + '%' }"></div>
                </div>
              </div>
            </template>
            <div v-else class="reader-chapters-loading">
              <div class="reader-chapters-empty">
                <span class="reader-chapters-dot" style="background-color: var(--reader-accent)"></span>
                <span class="reader-chapters-title">{{ t("章节概览") }}</span>
                <span class="reader-chapters-empty-hint">
                  {{
                    configStatus?.hasAi === false
                      ? t("配置 AI 模型后将自动载入章节进度条")
                      : t("正在载入章节进度条…")
                  }}
                </span>
              </div>
              <div v-if="configStatus?.hasAi !== false" class="reader-chapters-shimmer"></div>
            </div>
          </div>
        </div>

        <div ref="rowsElement" class="read-body" @scroll.passive="onTranscriptScroll()">
          <div v-if="pending" class="read-status-banner">{{ t("正在读取资料…") }}</div>
          <div v-if="error" class="read-status-banner error">
            <span>{{ t(error) }}</span>
            <button class="reader-explain-btn" type="button" @click="load(capture.source.url, undefined, true)">{{ t("重试") }}</button>
          </div>
          <div v-if="busy" class="read-status-banner">
            <span>{{ t(busy) }}…</span>
            <button class="reader-explain-btn" type="button" @click="stopAi()">{{ t("停止") }}</button>
          </div>

          <div class="read-transcript">
            <template v-for="row in capture.segments" :key="row.id">
              <div
                class="read-row"
                :data-row="row.id"
                :class="{ playing: preferences?.highlightLine !== false && currentRow === row.id }"
                @click="onRowClick($event, row.startMs)"
              >
                <span v-if="row.startMs !== undefined" class="read-row-time">{{ formatTime(row.startMs) }}</span>
                <div class="read-row-text">
                  <p :class="{ 'read-row-source-dim': isTranslated && !!translations[row.id] }">
                    <template v-for="(span, index) in spans(visibleText(row), row)" :key="index">
                      <mark
                        v-if="span.color"
                        class="reader-mark"
                        @click.stop="highlighterMode ? removeHighlight(span.highlightId) : undefined"
                      >{{ span.text }}</mark>
                      <template v-else>{{ span.text }}</template>
                    </template>
                  </p>
                  <span v-if="isTranslated && translations[row.id]" class="read-row-translation">
                    {{ translations[row.id] }}
                  </span>
                </div>
                <div class="read-row-actions">
                  <button
                    v-if="capture.source.kind !== 'wechat'"
                    class="read-row-annotate read-row-camera"
                    type="button"
                    :disabled="capturingRowId === row.id"
                    :title="t('截图保存到笔记')"
                    :aria-label="t('截图保存到笔记')"
                    @click.stop="captureRowScreenshot(row)"
                  >
                    <UiIcon name="camera" />
                  </button>
                  <button
                    class="read-row-annotate"
                    type="button"
                    :title="t('添加批注')"
                    @click.stop="startDraft('annotation', row)"
                  >＋</button>
                </div>
              </div>

              <!-- Inline annotations & screenshots right underneath their row -->
              <div v-if="typedNotes(row).length || rowScreenshots(row).length" class="read-annotations">
                <div v-for="shot in rowScreenshots(row)" :key="shot.id" class="read-annotation read-annotation-shot">
                  <div class="read-shot-wrap">
                    <img class="read-shot-img" :src="shot.imageDataUrl" :alt="shot.text">
                    <button
                      type="button"
                      class="read-shot-close"
                      :title="t('删除截图')"
                      :aria-label="t('删除截图')"
                      @click.stop="removeNote(record!.id, shot.id)"
                    >×</button>
                  </div>
                  <div class="read-annotation-actions">
                    <button type="button" @click="downloadScreenshot(shot)">{{ t("下载截图") }}</button>
                    <button type="button" @click="removeNote(record!.id, shot.id)">{{ t("删除") }}</button>
                  </div>
                </div>
                <div v-for="note in typedNotes(row)" :key="note.id" class="read-annotation">
                  <span class="read-annotation-text">{{ note.text }}</span>
                  <div class="read-annotation-actions">
                    <button type="button" @click="editNote(note)">{{ t("编辑") }}</button>
                    <button type="button" @click="removeNote(record!.id, note.id)">{{ t("删除") }}</button>
                  </div>
                </div>
              </div>
            </template>
          </div>
        </div>
      </article>
    </main>

    <!-- Bottom-right Floating Vertical Dock (exact Notidian 4 stacked pills) -->
    <div v-if="capture" class="reader-dock">
      <button
        type="button"
        class="dock-pill"
        :class="{ 'is-on': isTranslated }"
        @click="toggleTranslation()"
      >
        {{ t("译文") }}
      </button>
      <button
        v-if="capture.source.kind !== 'wechat'"
        type="button"
        class="dock-pill"
        :class="{ 'is-on': follow }"
        @click="toggleFollow()"
      >
        {{ t(follow ? "跟随中" : "跟随播放") }}
      </button>
      <button
        v-if="capture.source.kind !== 'wechat'"
        type="button"
        class="dock-pill"
        :title="t('播放速度')"
        @click="cycleSpeed()"
      >
        {{ speed }}x
      </button>
      <button
        type="button"
        class="dock-pill"
        :class="{ 'is-on': exportOpen }"
        @click="exportOpen = !exportOpen"
      >
        {{ t("同步") }}
      </button>
    </div>

    <!-- Floating Sync Target Picker beside the Sync dock pill -->
    <div v-if="capture && exportOpen" class="reader-sync-menu">
      <button class="reader-sync-option" type="button" @click="exportTo('obsidian')">Obsidian</button>
      <button class="reader-sync-option" type="button" @click="exportTo('notion')">Notion</button>
      <button class="reader-sync-option" type="button" @click="exportTo('file')">{{ t("下载 Markdown") }}</button>
      <button class="reader-sync-option" type="button" @click="exportTo('clipboard')">{{ t("复制 Markdown") }}</button>
    </div>

    <!-- Floating Selection Toolbar (Explain / Highlight) -->
    <div
      v-if="selection && fabPosition"
      class="reader-explain-fab"
      :style="{ left: fabPosition.x + 'px', top: fabPosition.y + 'px' }"
      @mousedown.prevent
    >
      <button type="button" @click="triggerExplain()">{{ t("解释") }}</button>
      <button type="button" @click="triggerSelectionHighlight()">{{ locale === "en" ? "Highlight" : "高亮" }}</button>
    </div>

    <!-- Anchored Bilingual Explain Popover -->
    <div
      v-if="explainModalOpen && selection"
      class="reader-explain-popover"
      role="dialog"
      :aria-label="t('解释')"
      :style="explainPopoverStyle"
    >
      <div class="reader-explain-header">
        <div class="reader-explain-term">
          <span class="reader-explain-word">{{ selection.text }}</span>
          <button
            type="button"
            class="reader-explain-btn"
            :title="t('朗读原文')"
            :aria-label="t('朗读原文')"
            @click="speakText(selection.text)"
          >
            <UiIcon name="speaker" />
          </button>
        </div>
        <button type="button" class="reader-explain-btn" :aria-label="t('关闭')" @click="closeExplainPopover()">✕</button>
      </div>

      <div class="reader-explain-content">
        <span v-if="!explanationDetail && !explanation && busy">{{ t("解释选中文本") }}…</span>

        <template v-else-if="explanationDetail">
          <div class="reader-explain-meta">
            <template v-if="displayMode === 'original'">
              <span v-if="explanationDetail.phoneticOriginal" class="reader-explain-phonetic">{{ explanationDetail.phoneticOriginal }}</span>
              <span v-if="explanationDetail.posOriginal" class="reader-explain-pos">{{ explanationDetail.posOriginal }}</span>
            </template>
            <template v-else-if="displayMode === 'translated'">
              <span v-if="explanationDetail.phoneticTranslated || explanationDetail.phoneticOriginal" class="reader-explain-phonetic">
                {{ explanationDetail.phoneticTranslated || explanationDetail.phoneticOriginal }}
              </span>
              <span v-if="explanationDetail.posTranslated" class="reader-explain-pos">{{ explanationDetail.posTranslated }}</span>
            </template>
            <template v-else>
              <span v-if="explanationDetail.phoneticOriginal" class="reader-explain-phonetic">{{ explanationDetail.phoneticOriginal }}</span>
              <span
                v-if="explanationDetail.phoneticTranslated && explanationDetail.phoneticTranslated !== explanationDetail.phoneticOriginal"
                class="reader-explain-phonetic reader-explain-phonetic-alt"
              >{{ explanationDetail.phoneticTranslated }}</span>
              <span v-if="explanationDetail.posOriginal || explanationDetail.posTranslated" class="reader-explain-pos">
                {{ [explanationDetail.posOriginal, explanationDetail.posTranslated].filter((v, i, a) => v && a.indexOf(v) === i).join(" · ") }}
              </span>
            </template>
          </div>

          <p v-if="displayMode !== 'original' && explanationDetail.translation" class="reader-explain-translation">
            {{ explanationDetail.translation }}
          </p>

          <div v-if="displayMode === 'original'" class="reader-explain-block">
            <p class="reader-explain-text">{{ explanationDetail.explanationOriginal }}</p>
          </div>
          <div v-else-if="displayMode === 'translated'" class="reader-explain-block">
            <p class="reader-explain-text">{{ explanationDetail.explanationTranslated }}</p>
          </div>
          <div v-else class="reader-explain-bilingual">
            <div class="reader-explain-block">
              <span class="reader-explain-lang">{{ explanationDetail.sourceLang === "zh" ? "中文" : "EN" }}</span>
              <p class="reader-explain-text">{{ explanationDetail.explanationOriginal }}</p>
            </div>
            <div v-if="explanationDetail.explanationTranslated && explanationDetail.explanationTranslated !== explanationDetail.explanationOriginal" class="reader-explain-block">
              <span class="reader-explain-lang">{{ explanationDetail.sourceLang === "zh" ? "EN" : "中文" }}</span>
              <p class="reader-explain-text">{{ explanationDetail.explanationTranslated }}</p>
            </div>
          </div>
        </template>

        <p v-else-if="explanation" class="reader-explain-text">{{ explanation }}</p>
      </div>

      <div v-if="explanationDetail || explanation" class="reader-explain-footer">
        <button type="button" class="reader-explain-btn" @click="speakText(formatExplanationText())">
          <UiIcon name="speaker" /> {{ t(speaking ? "停止朗读" : "朗读") }}
        </button>
        <button type="button" class="reader-explain-btn" @click="copyText(formatExplanationText())">
          <UiIcon name="copy" /> {{ t("复制") }}
        </button>
        <button type="button" class="reader-explain-btn" @click="saveExplanationAsNote()">
          {{ t("存为笔记") }}
        </button>
      </div>
    </div>

    <!-- Note / Annotation Draft Modal -->
    <div v-if="draft" class="overlay" @click.self="cancelDraft()">
      <form class="dialog inline-card" role="dialog" aria-modal="true" @submit.prevent="commitDraft()">
        <h2>{{ t(draft.kind === "annotation" ? "批注" : "笔记") }} <small v-if="draft.startMs !== undefined">{{ formatTime(draft.startMs) }}</small></h2>
        <p v-if="draft.quote" class="muted" style="margin: 6px 0 0;">{{ draft.quote }}</p>
        <textarea
          v-model="draft.text"
          rows="5"
          :placeholder="t('写下你的想法')"
          autofocus
          required
          @keydown.enter.exact.prevent="!$event.isComposing && commitDraft()"
        ></textarea>
        <div class="action-group">
          <button class="button subtle" type="button" @click="cancelDraft()">{{ t("取消") }}</button>
          <button class="button" type="button" :disabled="!!busy" @click="refineDraft()">{{ t(busy === "润色草稿" ? "润色中…" : "AI 润色") }}</button>
          <button class="button primary">{{ t("保存") }}</button>
        </div>
      </form>
    </div>

    <div v-if="feedback" class="reader-toast" role="status">{{ t(feedback) }}</div>
  </div>
</template>
