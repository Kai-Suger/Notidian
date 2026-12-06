<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { parseSource } from "@notidian/core";
import type { CaptureRecord } from "../adapters/storage";
import type { Annotation } from "@notidian/core";
import { useNotebook } from "./useNotebook";
import { interfaceLocale, translateInterface } from "./language";
import UiIcon from "./UiIcon.vue";

const props = defineProps<{ surface: "sidepanel" | "reader" }>();
const {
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
  speakText,
  refineDraft,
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
} = useNotebook(props.surface);

const t = (label: string) => translateInterface(label, preferences.value?.interfaceLanguage);
const locale = computed(() => interfaceLocale(preferences.value?.interfaceLanguage));
const searchInput = ref<HTMLInputElement>();
const notesSearch = ref("");
const noteQuestion = ref("");
const selectionFab = ref<{ x: number; y: number } | null>(null);
const selectionAnchor = ref<{ cx: number; top: number; bottom: number } | null>(null);
const selectionPanelOpen = ref(false);
const reader = props.surface === "reader";

const explainPopoverStyle = computed(() => {
  const anchor = selectionAnchor.value;
  const maxWidth = Math.min(340, window.innerWidth - 24);
  if (!anchor) return { left: "12px", top: "72px", width: maxWidth + "px" };
  const left = Math.min(Math.max(12, anchor.cx - maxWidth / 2), Math.max(12, window.innerWidth - maxWidth - 12));
  const spaceBelow = window.innerHeight - anchor.bottom - 12;
  if (spaceBelow < 210 && anchor.top > spaceBelow) {
    return {
      left: left + "px",
      bottom: Math.max(12, window.innerHeight - anchor.top + 8) + "px",
      width: maxWidth + "px",
    };
  }
  return {
    left: left + "px",
    top: Math.min(window.innerHeight - 140, anchor.bottom + 8) + "px",
    width: maxWidth + "px",
  };
});

function onDocumentMouseUp(event: MouseEvent) {
  if (tab.value !== "transcript" || !rowsElement.value) return;
  if (event.target instanceof Element && event.target.closest(".selection-fab, .explain-popover")) return;
  const hit = readSelectionFromContainer(rowsElement.value);
  if (!hit || (!hit.rect.width && !hit.rect.height)) {
    selectionFab.value = null;
    return;
  }
  selectionPanelOpen.value = false;
  const cx = hit.rect.left + hit.rect.width / 2;
  selectionAnchor.value = { cx, top: hit.rect.top, bottom: hit.rect.bottom };
  const halfWidth = 68;
  const x = Math.min(Math.max(halfWidth, window.innerWidth - halfWidth), Math.max(halfWidth, cx));
  const y = hit.rect.bottom + 46 > window.innerHeight ? Math.max(12, hit.rect.top - 42) : hit.rect.bottom + 8;
  selectionFab.value = { x, y };
}

async function triggerSelectionExplain() {
  selectionFab.value = null;
  selectionPanelOpen.value = true;
  await explain();
}

function triggerSelectionHighlight() {
  selectionFab.value = null;
  selectionPanelOpen.value = false;
  selectionAnchor.value = null;
  void saveHighlight();
}

function saveExplanationAsNote() {
  const resultText = formatExplanationText();
  if (!selection.value || !resultText) return;
  const picked = selection.value;
  selectionFab.value = null;
  selectionPanelOpen.value = false;
  selectionAnchor.value = null;
  selection.value = undefined;
  explanation.value = "";
  explanationDetail.value = null;
  startDraft("note", picked.row, picked.text);
  if (draft.value) draft.value.text = resultText;
}

function closeSelectionTools() {
  selectionFab.value = null;
  selectionPanelOpen.value = false;
  selectionAnchor.value = null;
  selection.value = undefined;
  explanation.value = "";
  explanationDetail.value = null;
}

async function submitNoteQuestion() {
  const q = noteQuestion.value.trim();
  if (!q || busy.value) return;
  noteQuestion.value = "";
  const ok = await askAboutNote(q);
  if (!ok && !noteQuestion.value) noteQuestion.value = q;
}

// Sidepanel exposes typography & accent while keeping Reader theme palettes exclusive to Reader.vue
const readingStyle = computed(() => ({
  "--reading-size": (preferences.value?.fontSize ?? 16) + "px",
  "--reading-height": String(preferences.value?.lineHeight ?? 1.7),
  "--accent": preferences.value?.accent ?? "#3b82f6",
}));

const tabs = [
  { id: "transcript" as const, label: "字幕" },
  { id: "overview" as const, label: "概览" },
  { id: "notes" as const, label: "笔记" },
];
const displayModes = [
  { id: "original" as const, label: "原文" },
  { id: "translated" as const, label: "译文" },
  { id: "bilingual" as const, label: "双语" },
];
const labels = { note: "笔记", highlight: "划线", annotation: "批注" };
const sourceLabels = { youtube: "YouTube", bilibili: "哔哩哔哩", wechat: "微信公众号" };
const transcriptLabel = computed(() => (capture.value?.source.kind === "wechat" ? "正文" : "字幕"));

const visibleNotes = computed(() => {
  const query = notesSearch.value.trim().toLowerCase();
  return query
    ? noteItems.value.filter(({ item, note }) =>
        [item.capture.title, item.capture.author, note.text, note.quote].some((text) => text?.toLowerCase().includes(query)),
      )
    : noteItems.value;
});

const groupedNotes = computed(() => {
  const map = new Map<string, { item: CaptureRecord; notes: Annotation[] }>();
  for (const { item, note } of visibleNotes.value) {
    const existing = map.get(item.id);
    if (existing) existing.notes.push(note);
    else map.set(item.id, { item, notes: [note] });
  }
  return [...map.values()];
});

const missingApiNotice = computed(() => {
  if (!configStatus.value) return false;
  if ((capture.value?.source.kind === "youtube" || parseSource(urlInput.value)?.kind === "youtube") && !configStatus.value.hasSupadata) {
    return true;
  }
  return !configStatus.value.hasAi && !configStatus.value.hasSupadata;
});

function closeMenus(event?: Event) {
  for (const menu of document.querySelectorAll<HTMLDetailsElement>(".toolbar-menu[open]")) {
    if (!(event?.target instanceof Node) || !menu.contains(event.target)) menu.open = false;
  }
  if (displayPopoverOpen.value && event?.target instanceof Element) {
    if (!event.target.closest(".display-popover, .display-toggle-btn")) {
      displayPopoverOpen.value = false;
    }
  }
  if (selectionFab.value && event?.target instanceof Element) {
    if (!event.target.closest(".selection-fab, .explain-popover")) {
      selectionFab.value = null;
    }
  }
  if (selectionPanelOpen.value && event?.target instanceof Element) {
    if (!event.target.closest(".explain-popover, .selection-fab, .segmented")) {
      closeSelectionTools();
    }
  }
}

function runSourceAction(action: () => void) {
  closeMenus();
  action();
}

function onLandingPaste(event: ClipboardEvent) {
  const pasted = event.clipboardData?.getData("text")?.trim() ?? "";
  if (pasted && parseSource(pasted)) {
    event.preventDefault();
    urlInput.value = pasted;
    void load(pasted);
  }
}

function onRowClick(event: MouseEvent, startMs?: number) {
  if (startMs === undefined) return;
  if (window.getSelection()?.toString().trim()) return;
  if (event.target instanceof Element && event.target.closest("button, a, mark.user-mark")) return;
  jump(startMs);
}

function shortcuts(event: KeyboardEvent) {
  const target = event.target;
  const inEditable = target instanceof Element && Boolean(target.closest("input, textarea, select, [contenteditable]"));

  if (event.altKey && event.key.toLowerCase() === "n" && !reader) {
    event.preventDefault();
    window.close();
    return;
  }
  if (!inEditable && !event.altKey && !event.ctrlKey && !event.metaKey) {
    if (event.key === "/" && tab.value === "transcript") {
      event.preventDefault();
      searchInput.value?.focus();
    } else if (event.key.toLowerCase() === "n" && capture.value && !draft.value) {
      event.preventDefault();
      startDraft("note");
    }
  }
  if (event.key === "Escape") {
    closeMenus();
    displayPopoverOpen.value = false;
    if (draft.value) cancelDraft();
    else {
      closeSelectionTools();
      exportOpen.value = false;
      propertyOpen.value = false;
    }
  }
}

onMounted(() => {
  window.addEventListener("keydown", shortcuts);
  window.addEventListener("pointerdown", closeMenus);
  document.addEventListener("mouseup", onDocumentMouseUp);
});
onUnmounted(() => {
  window.removeEventListener("keydown", shortcuts);
  window.removeEventListener("pointerdown", closeMenus);
  document.removeEventListener("mouseup", onDocumentMouseUp);
});
</script>

<template>
  <div
    class="workspace"
    :class="reader ? 'wide-workspace' : 'panel-workspace'"
    :data-theme="preferences?.theme ?? 'system'"
    :data-font="preferences?.fontFamily ?? 'sans'"
    :data-color-links="String(preferences?.colorLinks !== false)"
    :style="readingStyle"
    :lang="locale"
  >
    <main class="work-area" :class="{ 'has-source': capture }">
      <header v-if="reader || !capture" class="workspace-toolbar">
        <a v-if="reader" class="brand" href="reader.html" :title="t('阅读器')">
          <img class="brand-icon" src="/icon-32.png" alt=""> Notidian
        </a>
        <form v-if="reader && capture" class="link-form" @submit.prevent="load()">
          <input v-model="urlInput" type="url" :aria-label="t('资料链接')" :placeholder="t('YouTube、B 站或微信公众号链接')" required>
          <button class="button" :disabled="pending">{{ t("打开") }}</button>
        </form>
        <div class="top-actions">
          <button
            class="button toolbar-button icon-button display-toggle-btn"
            :aria-pressed="displayPopoverOpen"
            :aria-label="t('显示设置')"
            :title="t('显示设置')"
            @click="displayPopoverOpen = !displayPopoverOpen"
          >
            <UiIcon name="font" />
          </button>
          <button v-if="!reader" class="button toolbar-button icon-button" :aria-label="t('阅读器')" :title="t('阅读器')" @click="asReader()"><UiIcon name="reader" /></button>
          <button class="button toolbar-button icon-button" :aria-label="t('设置')" :title="t('设置')" @click="openSettings()"><UiIcon name="settings" /></button>
        </div>
      </header>

      <!-- Compact Typography & Appearance Popover (no Reader color themes in Sidepanel) -->
      <aside v-if="displayPopoverOpen && preferences" class="display-popover" role="dialog" :aria-label="t('显示设置')">
        <div class="display-popover-row">
          <span>{{ t("字号") }}</span>
          <div class="action-group">
            <button class="button subtle" @click="updateDisplaySetting('fontSize', Math.max(12, preferences.fontSize - 1))">A−</button>
            <span class="match-count">{{ preferences.fontSize }}px</span>
            <button class="button subtle" @click="updateDisplaySetting('fontSize', Math.min(24, preferences.fontSize + 1))">A+</button>
          </div>
        </div>
        <div class="display-popover-row">
          <span>{{ t("行高") }}</span>
          <div class="action-group">
            <button class="button subtle" @click="updateDisplaySetting('lineHeight', Math.max(1.2, Number((preferences.lineHeight - 0.1).toFixed(2))))">−</button>
            <span class="match-count">{{ preferences.lineHeight }}</span>
            <button class="button subtle" @click="updateDisplaySetting('lineHeight', Math.min(2.4, Number((preferences.lineHeight + 0.1).toFixed(2))))">+</button>
          </div>
        </div>
        <div class="display-popover-row">
          <span>{{ t("字体") }}</span>
          <div class="segmented">
            <button :aria-pressed="preferences.fontFamily === 'sans'" @click="updateDisplaySetting('fontFamily', 'sans')">{{ t("无衬线") }}</button>
            <button :aria-pressed="preferences.fontFamily === 'serif'" @click="updateDisplaySetting('fontFamily', 'serif')">{{ t("衬线") }}</button>
          </div>
        </div>
        <div class="display-popover-row">
          <span>{{ t("主题") }}</span>
          <div class="segmented">
            <button :aria-pressed="preferences.theme === 'system'" @click="updateDisplaySetting('theme', 'system')">{{ t("跟随系统") }}</button>
            <button :aria-pressed="preferences.theme === 'light'" @click="updateDisplaySetting('theme', 'light')">{{ t("浅色") }}</button>
            <button :aria-pressed="preferences.theme === 'dark'" @click="updateDisplaySetting('theme', 'dark')">{{ t("深色") }}</button>
          </div>
        </div>
      </aside>

      <!-- API Key Onboarding / Interrupted Task Notices -->
      <div v-if="missingApiNotice" class="notice warning" role="status">
        <span>{{ t("尚未配置 API Key，部分功能将不可用。") }}</span>
        <button class="button primary" @click="openSettings('models')">{{ t("打开设置") }}</button>
      </div>
      <div v-for="taskItem in interruptedTasks" :key="taskItem.id" class="notice warning" role="status">
        <span>{{ t("有未完成的 AI 任务在后台中断，可以重新发起。") }}</span>
        <button class="button subtle" @click="dismissTask(taskItem.id)">{{ t("忽略") }}</button>
      </div>

      <!-- Empty / Landing State (Marcellus Hero in Reader mode) -->
      <section v-if="!capture" class="opener" :class="{ 'reader-hero': reader }">
        <template v-if="reader">
          <img class="reader-hero-logo" src="/logo-256.png" alt="">
          <h1 class="reader-wordmark">Notidian</h1>
        </template>
        <h1 v-else>{{ t("打开一份资料") }}</h1>
        <p>{{ t("在视频或文章页面打开此侧栏，也可以直接粘贴链接。") }}</p>
        <form class="link-form" @submit.prevent="load()">
          <input
            v-model="urlInput"
            type="url"
            :aria-label="t('资料链接')"
            :placeholder="t('YouTube、B 站或微信公众号链接')"
            required
            @paste="onLandingPaste"
          >
          <button class="button primary" :disabled="pending">{{ t("打开") }}</button>
        </form>
        <button class="button subtle notes-entry" @click="tab = 'notes'; showAllNotes(true)">{{ t("查看历史笔记") }}</button>
      </section>

      <!-- Active Source Header -->
      <header v-if="capture" class="source-header">
        <div class="source-top">
          <div class="source-info">
            <h1 :title="record?.properties?.title || capture.title">{{ record?.properties?.title || capture.title }}</h1>
            <div class="source-context">
              <span v-if="record?.properties?.author || capture.author" class="source-author">{{ record?.properties?.author || capture.author }}</span>
              <a class="source-link" :href="capture.source.url" target="_blank" rel="noreferrer">{{ t(sourceLabels[capture.source.kind]) }} <UiIcon name="arrow" /></a>
              <span v-if="record?.properties?.published || capture.publishedAt">· {{ record?.properties?.published || capture.publishedAt }}</span>
              <span v-if="highlightCount > 0" class="badge-pill">{{ highlightCount }} {{ t("条划线") }}</span>
            </div>
          </div>
          <div v-if="!reader" class="top-actions">
            <button class="button toolbar-button icon-button display-toggle-btn" :aria-pressed="displayPopoverOpen" :aria-label="t('显示设置')" :title="t('显示设置')" @click="displayPopoverOpen = !displayPopoverOpen"><UiIcon name="font" /></button>
            <button class="button toolbar-button icon-button" :aria-label="t('阅读器')" :title="t('阅读器')" @click="asReader()"><UiIcon name="reader" /></button>
            <button class="button toolbar-button icon-button" :aria-label="t('设置')" :title="t('设置')" @click="openSettings()"><UiIcon name="settings" /></button>
          </div>
        </div>

        <div class="source-controls">
          <div class="source-actions">
            <button class="button source-action" :aria-expanded="propertyOpen" aria-controls="source-properties" @click="propertyOpen = !propertyOpen; exportOpen = false">
              {{ t("属性") }} <UiIcon name="chevron" class="chevron" />
            </button>
            <button class="button source-action" :aria-expanded="exportOpen && archiveReady" aria-controls="source-export" :disabled="!archiveReady" @click="quickSyncOrToggle()">
              {{ t("同步") }} <UiIcon name="share" />
            </button>
          </div>
          <div class="segmented language-switch" role="group" :aria-label="t('文字显示')">
            <button v-for="mode in displayModes" :key="mode.id" :aria-pressed="mode.id === displayMode" @click="switchMode(mode.id)">{{ t(mode.label) }}</button>
          </div>
        </div>

        <!-- Compact Click-to-Edit Properties Panel (matches original Notidian .props-panel) -->
        <div v-show="propertyOpen" id="source-properties" class="props-panel">
          <div class="prop-row">
            <span class="prop-key">{{ t("标题") }}</span>
            <input v-model="exportTitle" class="prop-value prop-editable" @blur="saveProperties()" @keydown.enter.prevent="($event.target as HTMLInputElement).blur()">
          </div>
          <div class="prop-row">
            <span class="prop-key">{{ t("资料链接") }}</span>
            <a class="prop-value prop-link" :href="capture.source.url" target="_blank" rel="noreferrer">{{ capture.source.url }}</a>
          </div>
          <div class="prop-row">
            <span class="prop-key">{{ t("作者") }}</span>
            <input v-model="exportAuthor" class="prop-value prop-editable" @blur="saveProperties()" @keydown.enter.prevent="($event.target as HTMLInputElement).blur()">
          </div>
          <div class="prop-row">
            <span class="prop-key">{{ t("发布时间") }}</span>
            <input v-model="exportPublished" class="prop-value prop-editable" placeholder="YYYY-MM-DD" @blur="saveProperties()" @keydown.enter.prevent="($event.target as HTMLInputElement).blur()">
          </div>
          <div class="prop-row">
            <span class="prop-key">{{ t("创建时间") }}</span>
            <input v-model="exportCreated" class="prop-value prop-editable" placeholder="YYYY-MM-DD" @blur="saveProperties()" @keydown.enter.prevent="($event.target as HTMLInputElement).blur()">
          </div>
          <div class="prop-row">
            <span class="prop-key">{{ t("说明") }}</span>
            <textarea v-model="exportDescription" class="prop-value prop-editable prop-description" rows="2" placeholder="—" @blur="saveProperties()"></textarea>
          </div>
          <div class="prop-row">
            <span class="prop-key">{{ t("标签（用逗号分隔）").replace(/（.*?）|\(.*?\)/u, "") }}</span>
            <input v-model="exportTags" class="prop-value prop-editable" placeholder="Notidian" @blur="saveProperties()" @keydown.enter.prevent="($event.target as HTMLInputElement).blur()">
          </div>
          <div class="prop-footer">
            <button class="prop-refresh-btn" type="button" @click="load(capture.source.url, undefined, true)">{{ t("刷新资料") }}</button>
          </div>
        </div>

        <!-- Sync & Export Drawer -->
        <section v-show="exportOpen && archiveReady" id="source-export" class="inline-card source-details">
          <label class="check"><input v-model="includeTranscript" type="checkbox"> {{ t("包含字幕或正文") }}</label>
          <select v-if="availableTemplates.length" v-model="exportTemplate" :aria-label="t('Markdown 模板')">
            <option value="">{{ t("使用默认模板") }}</option>
            <option v-for="entry in availableTemplates" :key="entry.id" :value="entry.id">{{ entry.name }}</option>
          </select>
          <div class="action-group">
            <button class="button primary" @click="exportTo('obsidian')">{{ t("发送到 Obsidian") }}</button>
            <button class="button" @click="exportTo('notion')">{{ t("同步到 Notion") }}</button>
            <button class="button" @click="exportTo('file')">{{ t("下载 Markdown") }}</button>
            <button class="button" @click="exportTo('clipboard')">{{ t("复制 Markdown") }}</button>
          </div>
        </section>

        <nav class="view-switcher" :aria-label="t('阅读视图')">
          <template v-for="item in tabs" :key="item.id">
            <div v-if="item.id === 'overview'" class="view-tab-slot" :class="{ active: tab === 'overview' }">
              <button
                type="button"
                class="view-tab-main"
                :aria-pressed="tab === 'overview'"
                @click="tab = 'overview'"
              >{{ t(item.label) }}</button>
              <button
                type="button"
                class="view-tab-refresh"
                :class="{ spinning: busy === '生成概览' }"
                :disabled="!!busy"
                :title="t('重新生成')"
                :aria-label="t('重新生成')"
                @click.stop="tab = 'overview'; generateOverview()"
              >
                <UiIcon name="reset" />
              </button>
            </div>
            <button v-else type="button" :aria-pressed="tab === item.id" @click="tab = item.id">
              {{ t(item.id === "transcript" ? transcriptLabel : item.label) }}
            </button>
          </template>
        </nav>
      </header>

      <div v-if="pending" class="notice" role="status">{{ t("正在读取资料…") }}</div>
      <div v-if="error" class="notice error" role="alert">
        <span>{{ t(error) }}</span>
        <button v-if="urlInput" class="button subtle" @click="load(urlInput, undefined, true)">{{ t("重试") }}</button>
      </div>
      <div v-if="busy" class="notice activity" role="status">
        <span>{{ t(busy) }}…</span><button class="button subtle" @click="stopAi()">{{ t("停止") }}</button>
      </div>
      <div v-if="highlighterMode && capture" class="notice warning" role="status">
        <span>{{ t("划线模式已开启：划选文字即可划线，点击高亮可取消") }}</span>
        <div class="action-group">
          <input v-model="noteColor" type="color" :aria-label="t('划线颜色')">
          <button class="button subtle" @click="highlighterMode = false">{{ t("关闭") }}</button>
        </div>
      </div>

      <!-- Main Reading Layout -->
      <div v-if="capture" v-show="reader || tab !== 'notes'" class="reading-layout" :class="{ 'with-player': !!embedUrl }">
        <aside v-if="embedUrl" class="player-area" :class="{ pinned: preferences?.pinPlayer !== false }">
          <iframe ref="frame" :key="embedUrl" :src="embedUrl" :title="t('视频播放器')" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen></iframe>
          <a class="alternate-source" :href="sourceLink(capture.source, timeMs)" target="_blank" rel="noreferrer">{{ t("在原页面播放 ↗") }}</a>
        </aside>

        <div class="main-column">
          <section v-show="tab === 'transcript'" class="reading-pane transcript-pane">
            <div class="reading-tools">
              <div class="action-group text-tools">
                <h2>{{ t(capture.source.kind === "wechat" ? "文章正文" : "完整字幕") }}</h2>
                <div class="action-group">
                  <button
                    class="button subtle icon-button"
                    :aria-pressed="highlighterMode"
                    :aria-label="t('划线模式')"
                    :title="t('划线模式')"
                    @click="highlighterMode = !highlighterMode"
                  >
                    <UiIcon name="highlighter" />
                  </button>
                  <button class="button subtle icon-button" :title="t('复制字幕')" :aria-label="t('复制字幕')" @click="copyTranscript()"><UiIcon name="copy" /></button>
                  <details class="toolbar-menu">
                    <summary class="button subtle icon-button" :aria-label="t('文字操作')" :title="t('文字操作')"><UiIcon name="more" /></summary>
                    <div class="menu-panel">
                      <button v-if="displayMode !== 'original'" class="button subtle" :disabled="!!busy" @click="runSourceAction(() => translate())">{{ t("补充翻译") }}</button>
                      <button class="button subtle" :disabled="!!busy" @click="runSourceAction(polish)">{{ t("校订") }}</button>
                      <button class="button subtle" @click="runSourceAction(downloadTranscriptTxt)">{{ t("导出 TXT") }}</button>
                      <button class="button subtle destructive" @click="runSourceAction(resetAnnotations)">{{ t("重置批注") }}</button>
                      <label v-if="record?.polished && Object.keys(record.polished).length" class="check"><input v-model="usePolished" type="checkbox">{{ t("显示校订") }}</label>
                    </div>
                  </details>
                </div>
              </div>
              <div class="search-bar">
                <span class="search-icon" aria-hidden="true"></span>
                <input ref="searchInput" v-model="search" type="search" :aria-label="t('搜索原文或译文')" :placeholder="t('搜索原文或译文')" @keydown.enter.prevent="nextMatch($event.shiftKey ? -1 : 1)">
                <span v-if="search" class="match-count">{{ matchingRows.length ? match + 1 : 0 }}/{{ matchingRows.length }}</span>
                <button v-if="search" class="button subtle" :disabled="!matchingRows.length" :aria-label="t('上一个结果')" @click="nextMatch(-1)">↑</button>
                <button v-if="search" class="button subtle" :disabled="!matchingRows.length" :aria-label="t('下一个结果')" @click="nextMatch(1)">↓</button>
              </div>
            </div>

            <!-- Transcript Rows -->
            <div ref="rowsElement" class="transcript" :class="{ 'highlighter-armed': highlighterMode }" @scroll.passive="onTranscriptScroll()">
              <article
                v-for="row in capture.segments"
                :key="row.id"
                class="line"
                :data-row="row.id"
                :class="{
                  'current-line': preferences?.highlightLine !== false && currentRow === row.id,
                  'match-line': matchingRows[match]?.id === row.id,
                }"
                @click="onRowClick($event, row.startMs)"
              >
                <button v-if="row.startMs !== undefined" class="timestamp" :aria-label="t('跳到') + ' ' + formatTime(row.startMs)" @click.stop="jump(row.startMs)">{{ formatTime(row.startMs) }}</button>
                <div class="line-content">
                  <p v-if="displayMode !== 'translated' || !translations[row.id]" :class="{ 'source-secondary': displayMode === 'bilingual' && !!translations[row.id] }">
                    <template v-for="(span, index) in spans(visibleText(row), row)" :key="index">
                      <mark
                        v-if="span.searchHit"
                        class="search-hit"
                        :class="{ 'active-hit': span.activeHit }"
                      >{{ span.text }}</mark>
                      <mark
                        v-else-if="span.color"
                        class="user-mark"
                        :style="{ backgroundColor: span.color }"
                        :title="t('删除')"
                        @click.stop="highlighterMode ? removeHighlight(span.highlightId) : undefined"
                      >{{ span.text }}</mark>
                      <template v-else>{{ span.text }}</template>
                    </template>
                  </p>
                  <p v-if="displayMode !== 'original' && translations[row.id]" class="translation" :class="{ 'primary-line': displayMode === 'bilingual' }">
                    <template v-for="(span, index) in spans(translations[row.id] || '', row)" :key="index">
                      <mark v-if="span.searchHit" class="search-hit" :class="{ 'active-hit': span.activeHit }">{{ span.text }}</mark>
                      <mark v-else-if="span.color" class="user-mark" :style="{ backgroundColor: span.color }">{{ span.text }}</mark>
                      <template v-else>{{ span.text }}</template>
                    </template>
                  </p>
                  <button v-if="displayMode !== 'original' && failedTranslationIds.includes(row.id)" class="button subtle row-retry" @click.stop="translate([row.id])">
                    {{ t("重试") }}
                  </button>
                  <button v-for="note in typedNotes(row)" :key="note.id" class="inline-annotation" @click.stop="editNote(note)">{{ note.text }}</button>
                  <div v-if="rowScreenshots(row).length" class="inline-screenshots">
                    <div
                      v-for="shot in rowScreenshots(row)"
                      :key="shot.id"
                      class="inline-screenshot-wrap"
                    >
                      <button
                        type="button"
                        class="inline-screenshot-thumb"
                        :title="t('在笔记中查看截图')"
                        @click.stop="tab = 'notes'; showAllNotes(false)"
                      >
                        <img :src="shot.imageDataUrl" :alt="shot.text">
                      </button>
                      <button
                        type="button"
                        class="inline-screenshot-close"
                        :title="t('删除截图')"
                        :aria-label="t('删除截图')"
                        @click.stop="removeNote(record!.id, shot.id)"
                      >×</button>
                    </div>
                  </div>
                </div>
                <div class="line-actions">
                  <button
                    v-if="capture.source.kind !== 'wechat'"
                    type="button"
                    class="line-action line-camera"
                    :disabled="capturingRowId === row.id"
                    :aria-label="t('截图保存到笔记')"
                    :title="t('截图保存到笔记')"
                    @click.stop="captureRowScreenshot(row)"
                  >
                    <UiIcon name="camera" />
                  </button>
                  <button class="line-action" :aria-label="t('添加批注')" :title="t('添加批注')" @click.stop="startDraft('annotation', row)">＋</button>
                </div>
              </article>
            </div>

            <footer v-if="reader && capture.source.kind !== 'wechat'" class="action-group playback-tools">
              <label class="check switch"><input v-model="follow" type="checkbox" role="switch">{{ t("跟随播放") }}</label>
              <select :value="speed" :aria-label="t('播放速度')" @change="changeSpeed">
                <option v-for="rate in [0.5, 0.75, 1, 1.25, 1.5, 2]" :key="rate" :value="rate">{{ rate }}×</option>
              </select>
              <button class="button quiet note-at-time" @click="startDraft('note')">{{ t("记下") }} {{ formatTime(timeMs) }}</button>
            </footer>

            <!-- Floating centered Follow playback pill in sidepanel (matches original Notidian) -->
            <button
              v-if="!reader && capture.source.kind !== 'wechat'"
              type="button"
              class="follow-playback-btn"
              :class="{ following: follow }"
              :aria-pressed="follow"
              @click="toggleFollow()"
            >
              {{ t(follow ? "跟随中" : "跟随播放") }}
            </button>
          </section>

          <!-- Overview Tab -->
          <section v-if="tab === 'overview'" class="reading-pane overview">
            <template v-if="overview">
              <p v-if="overview.summary" class="multiline" style="margin: 4px 0 12px;">{{ localized("overview:summary", overview.summary) }}</p>
              <article v-for="(chapter, index) in overview.chapters" :key="index" class="overview-section">
                <button v-if="chapter.startMs !== undefined" class="timestamp" @click="jump(chapter.startMs)">{{ formatTime(chapter.startMs) }}</button>
                <div>
                  <h2>{{ localized("chapter-title:" + index, chapter.title) }}</h2>
                  <p class="multiline">{{ localized("chapter-text:" + index, chapter.text) }}</p>
                </div>
              </article>
              <h2 v-if="overview.quotes.length" style="margin-top: 14px;">{{ t("重点引用") }}</h2>
              <blockquote v-for="(quote, index) in overview.quotes" :key="index">
                <button v-if="quote.startMs !== undefined" class="timestamp" @click="jump(quote.startMs)">{{ formatTime(quote.startMs) }}</button>
                <p class="multiline">{{ localized("quote:" + index, quote.text) }}</p>
                <div class="action-group" style="margin-top: 6px;">
                  <button class="button subtle" @click="startDraft('note', { id: 'quote:' + index, text: quote.text, startMs: quote.startMs }, quote.text)">{{ t("存为笔记") }}</button>
                  <button class="button subtle" @click="copyText(localized('quote:' + index, quote.text))"><UiIcon name="copy" /> {{ t("复制") }}</button>
                </div>
              </blockquote>
            </template>
            <p v-else class="muted" style="margin-top: 12px;">{{ t("从这份资料生成摘要、章节和可追溯引用。") }}</p>
          </section>
        </div>
      </div>

      <!-- Notes Tab (Per-Source Collapsible Grouping in All Notes) -->
      <section v-if="tab === 'notes'" class="notes-pane">
        <div class="notes-scroll">
          <div class="reading-tools">
            <div v-if="capture" class="action-group">
              <div class="segmented" role="group" :aria-label="t('笔记范围')">
                <button :aria-pressed="!showHistory" @click="showAllNotes(false)">{{ t("当前资料") }}</button>
                <button :aria-pressed="showHistory" @click="showAllNotes(true)">{{ t("全部") }}</button>
              </div>
            </div>
            <input v-model="notesSearch" type="search" :aria-label="t('搜索笔记')" :placeholder="t('搜索笔记、标题或作者')">
          </div>
          <p v-if="!visibleNotes.length" class="muted">{{ t(notesSearch ? "没有匹配的笔记" : "这里还没有笔记") }}</p>

          <!-- Grouped accordion view when showing All Notes -->
          <template v-if="showHistory">
            <details v-for="group in groupedNotes" :key="group.item.id" class="note-group" open>
              <summary>
                <span style="min-width: 0; overflow: hidden; text-overflow: ellipsis;">
                  {{ group.item.properties?.title || group.item.capture.title }}
                  <small class="muted" style="font-weight: 450; margin-left: 6px;">
                    {{ group.item.capture.author ? group.item.capture.author + " · " : "" }}{{ group.notes.length }} {{ t("条笔记") }}
                  </small>
                </span>
                <a class="source-link" :href="group.item.capture.source.url" target="_blank" rel="noreferrer" @click.stop>{{ t(sourceLabels[group.item.capture.source.kind]) }} <UiIcon name="arrow" /></a>
              </summary>
              <div class="note-group-body">
                <article v-for="note in group.notes" :key="note.id" class="note-card">
                  <div class="note-meta">
                    <span class="badge-pill">{{ t(labels[note.kind]) }}</span>
                    <a v-if="note.startMs !== undefined" class="timestamp" :href="sourceLink(group.item.capture.source, note.startMs)" target="_blank" rel="noreferrer">{{ formatTime(note.startMs) }}</a>
                  </div>
                  <p class="multiline">{{ note.text }}</p>
                  <img v-if="note.imageDataUrl" class="note-screenshot" :src="note.imageDataUrl" :alt="note.text">
                  <p v-if="note.quote" class="muted">{{ note.quote }}</p>
                  <div class="action-group">
                    <button class="button subtle" @click="copyText(note.text)"><UiIcon name="copy" /> {{ t("复制") }}</button>
                    <button v-if="note.imageDataUrl" class="button subtle" @click="downloadScreenshot(note)"><UiIcon name="download" /> {{ t("下载截图") }}</button>
                    <button v-if="note.startMs !== undefined" class="button subtle" @click="copyText(sourceLink(group.item.capture.source, note.startMs))">{{ t("复制时间链接") }}</button>
                    <button v-if="group.item.id === record?.id" class="button subtle" @click="editNote(note)">{{ t("编辑") }}</button>
                    <button class="button subtle destructive" @click="removeNote(group.item.id, note.id)">{{ t("删除") }}</button>
                  </div>
                </article>
              </div>
            </details>
          </template>

          <!-- Current source flat list -->
          <template v-else>
            <article v-for="{ item, note } in visibleNotes" :key="item.id + note.id" class="note-card">
              <div class="note-meta">
                <span class="badge-pill">{{ t(labels[note.kind]) }}</span>
                <button v-if="note.startMs !== undefined" class="timestamp" @click="jump(note.startMs)">{{ formatTime(note.startMs) }}</button>
              </div>
              <p class="multiline">{{ localized("note:" + note.id, note.text) }}</p>
              <img v-if="note.imageDataUrl" class="note-screenshot" :src="note.imageDataUrl" :alt="note.text">
              <p v-if="note.quote" class="muted">{{ note.quote }}</p>
              <div class="action-group">
                <button class="button subtle" @click="copyText(localized('note:' + note.id, note.text))"><UiIcon name="copy" /> {{ t("复制") }}</button>
                <button v-if="note.imageDataUrl" class="button subtle" @click="downloadScreenshot(note)"><UiIcon name="download" /> {{ t("下载截图") }}</button>
                <button v-if="note.startMs !== undefined" class="button subtle" @click="jump(note.startMs)"><UiIcon name="play" /> {{ t("播放") }}</button>
                <button v-if="note.startMs !== undefined" class="button subtle" @click="copyText(sourceLink(item.capture.source, note.startMs))">{{ t("复制时间链接") }}</button>
                <button class="button subtle" @click="editNote(note)">{{ t("编辑") }}</button>
                <button class="button subtle destructive" @click="removeNote(item.id, note.id)">{{ t("删除") }}</button>
              </div>
            </article>
          </template>
        </div>

        <!-- Bottom Q&A / Note Input Bar -->
        <form v-if="capture" class="notes-ask-bar" @submit.prevent="submitNoteQuestion()">
          <input
            v-model="noteQuestion"
            type="text"
            class="notes-ask-input"
            :disabled="!!busy"
            :aria-label="t('围绕这篇内容，有什么想问的？')"
            :placeholder="t('围绕这篇内容，有什么想问的？')"
          >
          <button
            type="submit"
            class="notes-send-btn"
            :disabled="!noteQuestion.trim() || !!busy"
            :aria-label="t('发送')"
            :title="t('发送')"
          >
            <UiIcon name="sendUp" />
          </button>
        </form>
      </section>
    </main>

    <!-- Floating Selection Toolbar (Explain / Highlight) -->
    <div
      v-if="selection && selectionFab"
      class="selection-fab"
      :style="{ left: selectionFab.x + 'px', top: selectionFab.y + 'px' }"
      @mousedown.prevent
    >
      <button type="button" @click="triggerSelectionExplain()">{{ t("解释") }}</button>
      <button type="button" @click="triggerSelectionHighlight()">{{ locale === "en" ? "Highlight" : "高亮" }}</button>
    </div>

    <!-- Anchored Bilingual Explain Popover -->
    <div
      v-if="selection && selectionPanelOpen"
      class="explain-popover"
      role="dialog"
      :aria-label="t('解释')"
      :style="explainPopoverStyle"
    >
      <div class="explain-popover-head">
        <div class="explain-popover-term">
          <span class="explain-popover-word">{{ selection.text }}</span>
          <button
            type="button"
            class="explain-popover-icon-btn"
            :title="t('朗读原文')"
            :aria-label="t('朗读原文')"
            @click="speakText(selection.text)"
          >
            <UiIcon name="speaker" />
          </button>
        </div>
        <button type="button" class="explain-popover-icon-btn" :aria-label="t('关闭')" @click="closeSelectionTools()">✕</button>
      </div>

      <div class="explain-popover-body">
        <p v-if="!explanationDetail && !explanation && busy" class="muted" style="margin: 0;">{{ t("解释选中文本") }}…</p>

        <template v-else-if="explanationDetail">
          <!-- Phonetic & Part-of-Speech Meta -->
          <div class="explain-meta">
            <template v-if="displayMode === 'original'">
              <span v-if="explanationDetail.phoneticOriginal" class="explain-phonetic">{{ explanationDetail.phoneticOriginal }}</span>
              <span v-if="explanationDetail.posOriginal" class="explain-pos">{{ explanationDetail.posOriginal }}</span>
            </template>
            <template v-else-if="displayMode === 'translated'">
              <span v-if="explanationDetail.phoneticTranslated || explanationDetail.phoneticOriginal" class="explain-phonetic">
                {{ explanationDetail.phoneticTranslated || explanationDetail.phoneticOriginal }}
              </span>
              <span v-if="explanationDetail.posTranslated" class="explain-pos">{{ explanationDetail.posTranslated }}</span>
            </template>
            <template v-else>
              <span v-if="explanationDetail.phoneticOriginal" class="explain-phonetic">{{ explanationDetail.phoneticOriginal }}</span>
              <span
                v-if="explanationDetail.phoneticTranslated && explanationDetail.phoneticTranslated !== explanationDetail.phoneticOriginal"
                class="explain-phonetic explain-phonetic-alt"
              >{{ explanationDetail.phoneticTranslated }}</span>
              <span v-if="explanationDetail.posOriginal || explanationDetail.posTranslated" class="explain-pos">
                {{ [explanationDetail.posOriginal, explanationDetail.posTranslated].filter((v, i, a) => v && a.indexOf(v) === i).join(" · ") }}
              </span>
            </template>
          </div>

          <!-- Translation Headline -->
          <p v-if="displayMode !== 'original' && explanationDetail.translation" class="explain-translation">
            {{ explanationDetail.translation }}
          </p>

          <!-- Mode-aware Explanation Body -->
          <div v-if="displayMode === 'original'" class="explain-block">
            <p class="explain-text">{{ explanationDetail.explanationOriginal }}</p>
          </div>
          <div v-else-if="displayMode === 'translated'" class="explain-block">
            <p class="explain-text">{{ explanationDetail.explanationTranslated }}</p>
          </div>
          <div v-else class="explain-bilingual">
            <div class="explain-block">
              <span class="explain-lang-tag">{{ explanationDetail.sourceLang === "zh" ? "中文" : "EN" }}</span>
              <p class="explain-text">{{ explanationDetail.explanationOriginal }}</p>
            </div>
            <div v-if="explanationDetail.explanationTranslated && explanationDetail.explanationTranslated !== explanationDetail.explanationOriginal" class="explain-block">
              <span class="explain-lang-tag">{{ explanationDetail.sourceLang === "zh" ? "EN" : "中文" }}</span>
              <p class="explain-text">{{ explanationDetail.explanationTranslated }}</p>
            </div>
          </div>
        </template>

        <p v-else-if="explanation" class="explain-text">{{ explanation }}</p>
      </div>

      <div v-if="explanationDetail || explanation" class="explain-popover-foot">
        <button type="button" class="button subtle" @click="speakText(formatExplanationText())">
          <UiIcon name="speaker" /> {{ t(speaking ? "停止朗读" : "朗读") }}
        </button>
        <button type="button" class="button subtle" @click="copyText(formatExplanationText())">
          <UiIcon name="copy" /> {{ t("复制") }}
        </button>
        <button type="button" class="button subtle" @click="saveExplanationAsNote()">
          {{ t("存为笔记") }}
        </button>
      </div>
    </div>

    <!-- Note / Annotation Draft Modal -->
    <div v-if="draft" class="overlay" @click.self="cancelDraft()">
      <form class="dialog inline-card" role="dialog" aria-modal="true" :aria-label="t(labels[draft.kind])" @submit.prevent="commitDraft()">
        <h2>{{ t(labels[draft.kind]) }} <small v-if="draft.startMs !== undefined">{{ formatTime(draft.startMs) }}</small></h2>
        <p v-if="draft.quote" class="muted" style="margin: 6px 0 0;">{{ draft.quote }}</p>
        <textarea
          v-model="draft.text"
          rows="5"
          :aria-label="t('笔记内容')"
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

    <div v-if="feedback" class="feedback" role="status">{{ t(feedback) }}</div>
  </div>
</template>
