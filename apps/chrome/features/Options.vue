<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { BUILTIN_TEMPLATES, PROVIDER_PRESETS, findProviderPreset, modelEndpoint } from "@notidian/core";
import type { NoteTemplate, ProviderPreset } from "@notidian/core";
import { DOC_PAGES } from "./docsContent";
import type { DocPage } from "./docsContent";
import { interfaceLocale, translateInterface } from "./language";
import { askWorker } from "../adapters/messages";
import { DEFAULT_PROMPTS } from "../adapters/prompts";
import type { PromptKey } from "../adapters/prompts";
import {
  READER_THEMES,
  exportBackup,
  importBackup,
  initialPreferences,
  listEffectiveTemplates,
  listRecords,
  readPreferences,
  savePreferences,
} from "../adapters/storage";
import type { Preferences, Provider } from "../adapters/storage";
import { download, errorMessage } from "./useNotebook";
import UiIcon from "./UiIcon.vue";

const settings = ref<Preferences>(structuredClone(initialPreferences));
const t = (label: string) => translateInterface(label, settings.value.interfaceLanguage);
const locale = computed(() => interfaceLocale(settings.value.interfaceLanguage));
const status = ref("");
const busy = ref(false);
const appVersion = chrome.runtime.getManifest().version;
const editingProviderId = ref<string | null>(null);
const selectedTemplateId = ref<string>("youtube-video");
const activeDocId = ref<DocPage["id"]>("overview");

const navStats = ref({
  watchTime: "0",
  notesCount: "0",
  timeSaved: "0",
  tokens: "0",
});

// Exact 6 sidebar nav sections matching original Notidian options.html
const sections = [
  { id: "general", title: "通用", icon: "general", description: "设置界面语言、外观与笔记保存行为。" },
  { id: "reader", title: "阅读器", icon: "reader", description: "调整字幕、文章和译文的阅读体验。" },
  { id: "models", title: "API 服务", icon: "models", description: "配置字幕来源、AI 模型以及 Notion API。" },
  { id: "docs", title: "使用文档", icon: "docs", description: "Notidian 使用指南与配置参考。" },
  { id: "highlights", title: "高亮", icon: "highlighter", description: "管理阅读高亮显示与导出方式。" },
  { id: "prompts", title: "提示词", icon: "prompts", description: "为各项 AI 功能自定义提示词。" },
  { id: "templates", title: "笔记模板", icon: "templates", description: "定义同步或导出时的 Markdown 笔记结构。" },
] as const;

type SectionId = (typeof sections)[number]["id"];
const activeSectionId = ref<SectionId>("general");
const activeSection = computed(() => sections.find((s) => s.id === activeSectionId.value) ?? sections[0]);
const sidebarNavSections = sections.filter((s) => s.id !== "templates");

const activeDoc = computed(() => DOC_PAGES.find((d) => d.id === activeDocId.value) ?? DOC_PAGES[0]!);

interface InlineToken {
  type: "text" | "bold" | "code" | "link";
  text: string;
  href?: string;
}

interface DocBlock {
  type: "h2" | "h3" | "p" | "ul" | "ol";
  tokens?: InlineToken[];
  items?: InlineToken[][];
}

function parseInlineTokens(raw: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  const pattern = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|`([^`]+)`|\*\*([^*]+)\*\*/gu;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(raw)) !== null) {
    if (match.index > last) tokens.push({ type: "text", text: raw.slice(last, match.index) });
    if (match[1] && match[2]) tokens.push({ type: "link", text: match[1], href: match[2] });
    else if (match[3]) tokens.push({ type: "code", text: match[3] });
    else if (match[4]) tokens.push({ type: "bold", text: match[4] });
    last = match.index + match[0].length;
  }
  if (last < raw.length) tokens.push({ type: "text", text: raw.slice(last) });
  return tokens;
}

const activeDocBlocks = computed<DocBlock[]>(() => {
  const raw = locale.value === "en" ? activeDoc.value.content.en : activeDoc.value.content.zh;
  return raw
    .split(/\n{2,}/u)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block): DocBlock => {
      const lines = block.split("\n").map((line) => line.trim());
      if (block.startsWith("### ")) return { type: "h3", tokens: parseInlineTokens(block.slice(4)) };
      if (block.startsWith("## ")) return { type: "h2", tokens: parseInlineTokens(block.slice(3)) };
      if (lines.every((line) => line.startsWith("- "))) {
        return { type: "ul", items: lines.map((line) => parseInlineTokens(line.slice(2))) };
      }
      if (lines.every((line) => /^\d+[.)]\s+/u.test(line))) {
        return { type: "ol", items: lines.map((line) => parseInlineTokens(line.replace(/^\d+[.)]\s+/u, ""))) };
      }
      return { type: "p", tokens: parseInlineTokens(lines.join(" ")) };
    });
});

const promptFields: ReadonlyArray<{ key: PromptKey; label: string; file: string }> = [
  { key: "overview", label: "概览", file: "analysis" },
  { key: "translate", label: "译文", file: "translation" },
  { key: "explain", label: "划词解释", file: "explain" },
  { key: "polish", label: "字幕校订", file: "polish" },
  { key: "note", label: "笔记润色", file: "note-cleanup" },
  { key: "description", label: "视频简介", file: "description" },
];

const featureOverrideFields: ReadonlyArray<{ key: PromptKey; label: string }> = [
  { key: "overview", label: "概览" },
  { key: "translate", label: "译文" },
  { key: "explain", label: "划词解释" },
  { key: "polish", label: "字幕校订" },
  { key: "note", label: "笔记润色" },
];

const sortedProviders = computed(() => {
  const activeId = settings.value.activeProvider;
  return [...settings.value.providers].sort((a, b) => (a.id === activeId ? -1 : b.id === activeId ? 1 : 0));
});

const isDarkResolved = computed(
  () =>
    settings.value.theme === "dark" ||
    (settings.value.theme === "system" && window.matchMedia?.("(prefers-color-scheme: dark)").matches),
);

const previewPalette = computed(() => {
  const def = READER_THEMES.find((item) => item.id === settings.value.readerTheme) ?? READER_THEMES[0]!;
  return isDarkResolved.value ? def.dark : def.light;
});

const effectiveTemplates = computed(() => listEffectiveTemplates(settings.value));
const activeTemplate = computed(
  () => effectiveTemplates.value.find((tpl) => tpl.id === selectedTemplateId.value) ?? effectiveTemplates.value[0],
);

function formatDurationCompact(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes <= 0) return "0";
  if (minutes < 60) return minutes + "m";
  return (minutes / 60).toFixed(1).replace(/\.0$/u, "") + "h";
}

function formatTokensCompact(count: number): string {
  if (count <= 0) return "0";
  if (count >= 1_000_000) return (count / 1_000_000).toFixed(1).replace(/\.0$/u, "") + "M";
  if (count >= 1_000) return (count / 1_000).toFixed(1).replace(/\.0$/u, "") + "k";
  return String(count);
}

async function computeUsageStats() {
  try {
    const records = await listRecords();
    let totalDurationMs = 0;
    let savedDurationMs = 0;
    let summarizedNotes = 0;
    let estTokens = 0;

    for (const rec of records) {
      const duration =
        rec.capture.durationMs ??
        rec.capture.segments.at(-1)?.endMs ??
        rec.capture.segments.at(-1)?.startMs ??
        0;
      totalDurationMs += duration;
      if (rec.overview || rec.annotations.length > 0) {
        summarizedNotes += 1;
        savedDurationMs += Math.round(duration * 0.65);
      }
      const hasTranslations = Object.values(rec.translations ?? {}).some((m) => Object.keys(m).length > 0);
      if (rec.overview || hasTranslations || (rec.polished && Object.keys(rec.polished).length > 0)) {
        const chars = rec.capture.segments.reduce((sum, seg) => sum + seg.text.length, 0);
        estTokens += Math.round(chars * 0.75);
      }
    }

    navStats.value = {
      watchTime: formatDurationCompact(totalDurationMs),
      notesCount: String(summarizedNotes),
      timeSaved: formatDurationCompact(savedDurationMs),
      tokens: formatTokensCompact(estTokens),
    };
  } catch {
    /* keep defaults */
  }
}

onMounted(async () => {
  settings.value = await readPreferences();
  void computeUsageStats();
  const params = new URLSearchParams(location.search);
  const requestedSection = params.get("section");
  if (requestedSection === "providers") activeSectionId.value = "models";
  else if (requestedSection === "sync") activeSectionId.value = "general";
  else if (requestedSection === "backup") activeSectionId.value = "highlights";
  else if (sections.some((s) => s.id === requestedSection)) activeSectionId.value = requestedSection as SectionId;
  const requestedDoc = params.get("doc");
  if (DOC_PAGES.some((d) => d.id === requestedDoc)) activeDocId.value = requestedDoc as DocPage["id"];
  const requestedTpl = params.get("template");
  if (requestedTpl) selectedTemplateId.value = requestedTpl;
});

function updateUrl(section: SectionId, extra?: Record<string, string>) {
  const url = new URL(location.href);
  url.search = "";
  url.searchParams.set("section", section);
  if (extra) {
    for (const [k, v] of Object.entries(extra)) url.searchParams.set(k, v);
  }
  history.replaceState(null, "", url.href);
}

function selectSection(id: SectionId) {
  activeSectionId.value = id;
  updateUrl(id, id === "docs" ? { doc: activeDocId.value } : undefined);
  window.scrollTo(0, 0);
}

function selectDoc(docId: DocPage["id"]) {
  activeDocId.value = docId;
  activeSectionId.value = "docs";
  updateUrl("docs", { doc: docId });
  window.scrollTo(0, 0);
}

function selectTemplate(id: string) {
  selectedTemplateId.value = id;
  activeSectionId.value = "templates";
  updateUrl("templates", { template: id });
  window.scrollTo(0, 0);
}

function openReader() {
  void chrome.tabs.create({ url: chrome.runtime.getURL("reader.html") });
}

function providerLogoUrl(provider: Provider): string {
  const preset = findProviderPreset(provider.id);
  const logoId = preset ? preset.id : "custom";
  return "/providers/" + logoId + ".svg";
}

function providerKeyUrl(provider: Provider): string {
  return findProviderPreset(provider.id)?.keyUrl ?? "";
}

function addFromPreset(preset: ProviderPreset) {
  const exists = settings.value.providers.find((p) => p.id === preset.id);
  const id =
    exists && preset.id !== "custom"
      ? `${preset.id}-${Date.now().toString(36)}`
      : preset.id === "custom"
        ? crypto.randomUUID()
        : preset.id;
  settings.value.providers.push({
    id,
    name: preset.name,
    endpoint: preset.endpoint,
    model: preset.model,
    apiKey: "",
    apiKeyRequired: preset.apiKeyRequired,
  });
  settings.value.activeProvider = id;
  editingProviderId.value = id;
}

function removeProvider(id: string) {
  settings.value.providers = settings.value.providers.filter((item) => item.id !== id);
  if (settings.value.activeProvider === id) settings.value.activeProvider = settings.value.providers[0]?.id ?? "";
  if (editingProviderId.value === id) editingProviderId.value = null;
}

function ensureEditableTemplate(tpl: NoteTemplate): NoteTemplate {
  const existing = settings.value.templates.find((item) => item.id === tpl.id);
  if (existing) return existing;
  const copy = structuredClone(tpl);
  settings.value.templates.push(copy);
  return copy;
}

function updateTemplateField<K extends keyof NoteTemplate>(tpl: NoteTemplate, key: K, value: NoteTemplate[K]) {
  const target = ensureEditableTemplate(tpl);
  target[key] = value;
}

function addTemplate() {
  const id = "tpl-" + crypto.randomUUID().slice(0, 8);
  settings.value.templates.push({
    id,
    name: t("新模板"),
    source: "any",
    triggers: [],
    noteNameFormat: "{{title}}",
    path: "",
    vault: "",
    body: "# {{title}}\n\n{{source}}\n\n{{content}}",
  });
  selectTemplate(id);
}

function duplicateTemplate(tpl: NoteTemplate) {
  const copy = structuredClone(tpl);
  copy.id = "tpl-" + crypto.randomUUID().slice(0, 8);
  copy.name = tpl.name + " (Copy)";
  settings.value.templates.push(copy);
  selectTemplate(copy.id);
}

function removeTemplate(id: string) {
  settings.value.templates = settings.value.templates.filter((item) => item.id !== id);
  if (BUILTIN_TEMPLATES.some((b) => b.id === id) && !settings.value.hiddenTemplates.includes(id)) {
    settings.value.hiddenTemplates.push(id);
  }
  settings.value.templateOrder = settings.value.templateOrder.filter((item) => item !== id);
  if (selectedTemplateId.value === id) {
    selectedTemplateId.value = effectiveTemplates.value[0]?.id ?? "";
  }
}

function moveTemplate(index: number, delta: number) {
  const order = effectiveTemplates.value.map((item) => item.id);
  const nextIndex = index + delta;
  if (nextIndex < 0 || nextIndex >= order.length) return;
  const [moved] = order.splice(index, 1);
  order.splice(nextIndex, 0, moved!);
  settings.value.templateOrder = order;
}

function resetBuiltinTemplates() {
  settings.value.hiddenTemplates = [];
  settings.value.templateOrder = [];
  settings.value.templates = settings.value.templates.filter((u) => !BUILTIN_TEMPLATES.some((b) => b.id === u.id));
  selectedTemplateId.value = BUILTIN_TEMPLATES[0]!.id;
  void save();
}

function exportTemplatesJson() {
  download("notidian-templates.json", JSON.stringify(effectiveTemplates.value, null, 2), "application/json;charset=utf-8");
  status.value = "已导出";
}

async function importTemplatesJson(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  input.value = "";
  try {
    const parsed = JSON.parse(await file.text()) as unknown;
    const list = Array.isArray(parsed) ? parsed : [];
    let added = 0;
    for (const raw of list) {
      if (!raw || typeof raw !== "object") continue;
      const item = raw as Record<string, unknown>;
      const name = typeof item.name === "string" ? item.name.trim() : "";
      const body = typeof item.body === "string" ? item.body : typeof item.noteContentFormat === "string" ? item.noteContentFormat : "";
      if (!name || !body) continue;
      settings.value.templates.push({
        id: typeof item.id === "string" && item.id.trim() ? item.id.trim() : "tpl-" + crypto.randomUUID().slice(0, 8),
        name,
        source: item.source === "youtube" || item.source === "bilibili" || item.source === "wechat" ? item.source : "any",
        triggers: Array.isArray(item.triggers) ? item.triggers.filter((x): x is string => typeof x === "string") : [],
        noteNameFormat: typeof item.noteNameFormat === "string" ? item.noteNameFormat : "{{title}}",
        path: typeof item.path === "string" ? item.path : "",
        vault: typeof item.vault === "string" ? item.vault : "",
        body,
      });
      added += 1;
    }
    status.value = added ? "已保存" : "备份格式无效";
  } catch (exception) {
    status.value = errorMessage(exception);
  }
}

function promptTextValue(key: PromptKey): string {
  const custom = settings.value.promptOverrides[key];
  return custom !== undefined && custom.trim() ? custom : DEFAULT_PROMPTS[key];
}

function onPromptInput(key: PromptKey, value: string) {
  if (value.trim() === DEFAULT_PROMPTS[key].trim() || !value.trim()) {
    delete settings.value.promptOverrides[key];
  } else {
    settings.value.promptOverrides[key] = value;
  }
}

function resetPrompt(key: PromptKey) {
  delete settings.value.promptOverrides[key];
}

function isPromptEdited(key: PromptKey): boolean {
  const custom = settings.value.promptOverrides[key];
  return Boolean(custom && custom.trim() && custom.trim() !== DEFAULT_PROMPTS[key].trim());
}

async function requestProviderOrigin(provider: Provider): Promise<boolean> {
  if (!provider.endpoint.trim()) return true;
  const endpoint = modelEndpoint(provider.endpoint);
  const origin = endpoint.protocol + "//" + endpoint.hostname + "/*";
  return chrome.permissions.request({ origins: [origin] });
}

async function save(testing = false) {
  if (busy.value) return false;
  busy.value = true;
  status.value = "";
  try {
    const data = structuredClone(JSON.parse(JSON.stringify(settings.value))) as Preferences;
    const active = data.providers.find((item) => item.id === data.activeProvider);
    let granted = true;
    if (testing && (!active?.endpoint.trim() || !active.model.trim())) {
      throw new Error(t("请填写当前模型的服务地址和模型名"));
    }
    for (const provider of data.providers) {
      if (!provider.endpoint.trim() || !provider.model.trim()) continue;
      const endpoint = modelEndpoint(provider.endpoint);
      const isLocal = ["localhost", "127.0.0.1"].includes(endpoint.hostname);
      if (provider.id === data.activeProvider && (testing || provider.apiKey.trim() || isLocal)) {
        const ok = await requestProviderOrigin(provider);
        if (!ok) granted = false;
      }
    }
    data.providers = data.providers.map((item) => ({ ...item, apiKey: item.apiKey.trim() }));
    data.supadataKey = data.supadataKey.trim();
    data.notionToken = data.notionToken.trim();
    await savePreferences(data);
    status.value = granted ? "设置已保存" : "设置已保存，模型服务尚未授权";
    return granted || !testing;
  } catch (exception) {
    status.value = errorMessage(exception);
    return false;
  } finally {
    busy.value = false;
  }
}

async function testSpecificProvider(provider: Provider) {
  if (busy.value) return;
  busy.value = true;
  status.value = "正在测试模型…";
  try {
    if (!provider.endpoint.trim() || !provider.model.trim()) {
      throw new Error(t("请填写当前模型的服务地址和模型名"));
    }
    const granted = await requestProviderOrigin(provider);
    if (!granted) throw new Error(t("请在设置中授权模型服务地址"));
    await askWorker({ kind: "test-provider", provider: { ...provider, apiKey: provider.apiKey.trim() } });
    status.value = "模型连接正常";
  } catch (exception) {
    status.value = errorMessage(exception);
  } finally {
    busy.value = false;
  }
}

async function testNotion() {
  if (busy.value) return;
  busy.value = true;
  status.value = "正在测试 Notion…";
  try {
    const res = await askWorker({
      kind: "test-notion",
      token: settings.value.notionToken.trim(),
      parent: settings.value.notionParent.trim(),
    });
    status.value = res.pageTitle ? `${t("Notion 连接正常")} (${res.pageTitle})` : "Notion 连接正常";
  } catch (exception) {
    status.value = errorMessage(exception);
  } finally {
    busy.value = false;
  }
}

async function clearCache() {
  try {
    await askWorker({ kind: "clear-cache" });
    void computeUsageStats();
    status.value = "缓存已清理";
  } catch (exception) {
    status.value = errorMessage(exception);
  }
}

async function exportData(fileName: string) {
  try {
    download(fileName, await exportBackup(), "application/json;charset=utf-8");
    status.value = "已导出";
  } catch (exception) {
    status.value = errorMessage(exception);
  }
}

async function importData(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  input.value = "";
  try {
    if (file.size > 64 * 1_024 * 1_024) throw new Error("备份文件超过 64 MB");
    const count = await importBackup(await file.text());
    settings.value = await readPreferences();
    void computeUsageStats();
    status.value = "已处理 " + count + " 份资料";
  } catch (exception) {
    status.value = errorMessage(exception);
  }
}
</script>

<template>
  <div class="options-layout settings-page" :data-theme="settings.theme" :lang="locale" :style="{ '--accent': settings.accent }">
    <!-- LEFT NAVIGATION (exact 6 items + Templates + 4-stat footer matching original Notidian) -->
    <nav class="options-nav" :aria-label="t('设置')">
      <div class="nav-brand">
        <img class="nav-logo" src="/logo-256.png" alt="">
        <span class="nav-title">{{ t("设置") }}</span>
      </div>

      <template v-for="section in sidebarNavSections" :key="section.id">
        <button
          type="button"
          class="nav-item"
          :class="{ active: activeSectionId === section.id }"
          @click="selectSection(section.id)"
        >
          <UiIcon :name="section.icon" class="nav-icon" />
          <span>{{ t(section.title) }}</span>
        </button>

        <!-- Expandable 4-page Documentation sub-navigation -->
        <div v-if="section.id === 'docs'" v-show="activeSectionId === 'docs'" class="docs-subnav">
          <button
            v-for="doc in DOC_PAGES"
            :key="doc.id"
            type="button"
            class="docs-subnav-item"
            :class="{ active: activeDocId === doc.id }"
            @click="selectDoc(doc.id)"
          >
            {{ locale === "en" ? doc.title.en : doc.title.zh }}
          </button>
        </div>
      </template>

      <!-- Sidebar Templates Quick List -->
      <div class="nav-templates">
        <div class="nav-group-label">{{ t("笔记模板") }}</div>
        <button type="button" class="button primary templates-new-btn" @click="addTemplate()">
          {{ t("新建模板") }}
        </button>
        <div class="template-items">
          <div
            v-for="tpl in effectiveTemplates"
            :key="tpl.id"
            class="template-item"
            :class="{ active: activeSectionId === 'templates' && activeTemplate?.id === tpl.id }"
            @click="selectTemplate(tpl.id)"
          >
            <div class="template-item-text">
              <strong>{{ tpl.name }}</strong>
              <span>{{ tpl.source === 'any' ? t('全部资料') : tpl.source }}</span>
            </div>
            <button
              type="button"
              class="template-trash"
              :title="t('移除模板')"
              @click.stop="removeTemplate(tpl.id)"
            >×</button>
          </div>
        </div>
      </div>

      <!-- Footer with 4 usage stats + version (matches original Notidian .nav-footer / .nav-stats) -->
      <div class="nav-footer">
        <div class="nav-stats" aria-label="Stats">
          <div class="nav-stat">
            <span>{{ t("总观看时长") }}</span>
            <strong>{{ navStats.watchTime }}</strong>
          </div>
          <div class="nav-stat">
            <span>{{ t("已总结笔记") }}</span>
            <strong>{{ navStats.notesCount }}</strong>
          </div>
          <div class="nav-stat">
            <span>{{ t("节省时间") }}</span>
            <strong>{{ navStats.timeSaved }}</strong>
          </div>
          <div class="nav-stat">
            <span>{{ t("总 Token") }}</span>
            <strong>{{ navStats.tokens }}</strong>
          </div>
        </div>
        <span class="nav-version">Notidian v{{ appVersion }}</span>
      </div>
    </nav>

    <!-- MAIN CONTENT -->
    <main class="options-main">
      <form class="options-form" @submit.prevent="save()">
        <header class="opt-section-header">
          <div>
            <h1>{{ activeSectionId === "docs" ? (locale === "en" ? activeDoc.title.en : activeDoc.title.zh) : t(activeSection.title) }}</h1>
            <p class="opt-lede">{{ t(activeSection.description) }}</p>
          </div>
          <button v-if="activeSectionId === 'reader'" class="button" type="button" @click="openReader()">
            <UiIcon name="reader" /> {{ t("打开阅读器") }}
          </button>
        </header>

        <!-- ===================== GENERAL ===================== -->
        <section v-show="activeSectionId === 'general'" class="opt-section">
          <div class="opt-card">
            <div class="opt-row">
              <div class="opt-row-info">
                <label>{{ t("界面语言") }}</label>
                <p class="opt-row-desc">{{ t("设置 Chrome 侧栏和阅读器的界面。") }}</p>
              </div>
              <div class="opt-row-control">
                <div class="opt-lang-switch" role="group">
                  <button type="button" :aria-pressed="settings.interfaceLanguage === 'en'" @click="settings.interfaceLanguage = 'en'">English</button>
                  <button type="button" :aria-pressed="settings.interfaceLanguage === 'zh'" @click="settings.interfaceLanguage = 'zh'">中文</button>
                  <button type="button" :aria-pressed="settings.interfaceLanguage === 'system'" @click="settings.interfaceLanguage = 'system'">{{ t("自动") }}</button>
                </div>
              </div>
            </div>

            <div class="opt-row">
              <div class="opt-row-info">
                <label for="theme-select">{{ t("主题") }}</label>
              </div>
              <div class="opt-row-control">
                <select id="theme-select" v-model="settings.theme" class="opt-select">
                  <option value="system">{{ t("跟随系统") }}</option>
                  <option value="light">{{ t("浅色") }}</option>
                  <option value="dark">{{ t("深色") }}</option>
                </select>
              </div>
            </div>

            <div class="opt-row">
              <div class="opt-row-info">
                <label>{{ t("主题颜色") }}</label>
              </div>
              <div class="opt-row-control action-group">
                <input v-model="settings.accent" class="color-swatch-input" type="color" :aria-label="t('主题颜色')">
                <button class="button subtle" type="button" @click="settings.accent = '#3b82f6'">{{ t("恢复默认") }}</button>
              </div>
            </div>

            <div class="opt-row">
              <div class="opt-row-info">
                <label>{{ t("版本") }} <span class="opt-version-tag">v{{ appVersion }}</span></label>
              </div>
            </div>
          </div>

          <!-- Video Chapter Timeline Slider Settings -->
          <div class="opt-card">
            <h2>{{ t("视频章节进度条") }}</h2>
            <div class="opt-row">
              <div class="opt-row-info">
                <label>{{ t("在视频下方显示多色章节概览进度条") }}</label>
                <p class="opt-row-desc">{{ t("在 B 站与 YouTube 播放器下方按章节展示多色时间轴，悬停可预览章节摘要并点击跳转。") }}</p>
              </div>
              <div class="opt-row-control">
                <label class="opt-switch"><input v-model="settings.showVideoChapterBar" type="checkbox"><span class="opt-switch-slider"></span></label>
              </div>
            </div>
            <div class="opt-row">
              <div class="opt-row-info">
                <label>{{ t("打开视频时自动生成章节概览") }}</label>
                <p class="opt-row-desc">{{ t("开启后访问新视频将自动拉取字幕并调用 AI 生成章节条（会消耗模型额度）；关闭则按需点击生成。") }}</p>
              </div>
              <div class="opt-row-control">
                <label class="opt-switch"><input v-model="settings.autoGenerateChapters" type="checkbox" :disabled="!settings.showVideoChapterBar"><span class="opt-switch-slider"></span></label>
              </div>
            </div>
          </div>

          <!-- Save behavior (integrated into General just like original Notidian) -->
          <div class="opt-card">
            <h2>{{ t("保存行为") }}</h2>
            <div class="opt-row">
              <div class="opt-row-info"><label>{{ t("默认同步目标") }}</label></div>
              <div class="opt-row-control">
                <select v-model="settings.defaultSyncTarget" class="opt-select">
                  <option value="ask">{{ t("每次选择") }}</option>
                  <option value="obsidian">Obsidian</option>
                  <option value="notion">Notion</option>
                </select>
              </div>
            </div>
            <div class="opt-row">
              <div class="opt-row-info"><label>{{ t("静默保存（不跳转切换 Obsidian 窗口）") }}</label></div>
              <div class="opt-row-control"><label class="opt-switch"><input v-model="settings.obsidianSilent" type="checkbox"><span class="opt-switch-slider"></span></label></div>
            </div>
            <div class="opt-row">
              <div class="opt-row-info"><label>{{ t("Obsidian 库名") }}</label></div>
              <div class="opt-row-control"><input v-model="settings.obsidianVault" class="opt-inline-input" :placeholder="t('可选，留空使用当前库')"></div>
            </div>
            <div class="opt-row">
              <div class="opt-row-info"><label>{{ t("Obsidian 文件夹") }}</label></div>
              <div class="opt-row-control"><input v-model="settings.obsidianFolder" class="opt-inline-input" :placeholder="t('例如 阅读资料')"></div>
            </div>
            <div class="opt-row">
              <div class="opt-row-info"><label>{{ t("Notion 父页面") }}</label></div>
              <div class="opt-row-control"><input v-model="settings.notionParent" class="opt-inline-input" :placeholder="t('页面链接或 ID')"></div>
            </div>
          </div>

          <!-- Shortcuts -->
          <div class="opt-card">
            <h2>{{ t("快捷键") }}</h2>
            <div class="opt-row">
              <div class="opt-row-info"><label>{{ t("打开") }} / {{ t("关闭") }} Notidian</label></div>
              <div class="opt-row-control"><span class="opt-kbd">Alt+N</span></div>
            </div>
            <div class="opt-row">
              <div class="opt-row-info"><label>{{ t("添加笔记") }}</label></div>
              <div class="opt-row-control"><span class="opt-kbd">N</span></div>
            </div>
            <div class="opt-row">
              <div class="opt-row-info"><label>{{ t("搜索原文或译文") }}</label></div>
              <div class="opt-row-control"><span class="opt-kbd">/</span></div>
            </div>
          </div>

          <!-- Templates Reset -->
          <div class="opt-card">
            <h2>{{ t("笔记模板") }}</h2>
            <div class="opt-row">
              <div class="opt-row-info"><label>{{ t("恢复内置模板") }}</label></div>
              <div class="opt-row-control">
                <button class="button" type="button" @click="resetBuiltinTemplates()">{{ t("恢复默认") }}</button>
              </div>
            </div>
          </div>

          <!-- All settings (Export / Import / Cache — matches original Notidian General bottom card) -->
          <div class="opt-card">
            <h2>{{ t("所有设置") }}</h2>
            <div class="opt-row">
              <div class="opt-row-info">
                <label>{{ t("导出所有设置与数据") }}</label>
                <p class="opt-row-desc">{{ t("备份包含资料、批注、划线和设置。API Key 与令牌需要在恢复后重新填写。") }}</p>
              </div>
              <div class="opt-row-control">
                <button class="button" type="button" @click="exportData('notidian-settings.json')">{{ t("导出") }}</button>
              </div>
            </div>
            <div class="opt-row">
              <div class="opt-row-info"><label for="import-settings-file">{{ t("导入设置与数据") }}</label></div>
              <div class="opt-row-control">
                <label class="button" for="import-settings-file" style="cursor: pointer;">{{ t("导入") }}</label>
                <input id="import-settings-file" type="file" accept=".json,application/json" style="display: none;" @change="importData">
              </div>
            </div>
            <div class="opt-row">
              <div class="opt-row-info">
                <label>{{ t("清理字幕缓存") }}</label>
                <p class="opt-row-desc">{{ t("清理可重新获取的字幕与翻译缓存，不会删除你的笔记、划线和批注。") }}</p>
              </div>
              <div class="opt-row-control">
                <button class="button destructive" type="button" @click="clearCache()">{{ t("清理字幕缓存") }}</button>
              </div>
            </div>
          </div>
        </section>

        <!-- ===================== READER ===================== -->
        <section v-show="activeSectionId === 'reader'" class="opt-section">
          <div
            class="reader-preview"
            :style="{
              background: previewPalette.bg,
              color: previewPalette.fg,
              fontFamily: settings.fontFamily === 'serif' ? 'var(--font-serif)' : 'var(--font-sans)',
            }"
          >
            <h3 class="reader-preview-title">Stanford Commencement Address</h3>
            <p class="reader-preview-meta" :style="{ color: previewPalette.muted }">Steve Jobs · 2005</p>
            <p class="reader-preview-body" :style="{ fontSize: settings.fontSize + 'px', lineHeight: String(settings.lineHeight) }">
              You’ve got to <span class="reader-preview-link">find what you love</span>. The only way to do great work is to love what you do. 唯有热爱你所做的事，才能成就伟大的作品。
            </p>
          </div>

          <div class="opt-card">
            <h2>{{ t("阅读外观") }}</h2>
            <div class="opt-row">
              <div class="opt-row-info"><label>{{ t("字体") }}</label></div>
              <div class="opt-row-control">
                <select v-model="settings.fontFamily" class="opt-select">
                  <option value="sans">{{ t("无衬线") }}</option>
                  <option value="serif">{{ t("衬线") }}</option>
                </select>
              </div>
            </div>
            <div class="opt-row">
              <div class="opt-row-info"><label for="reading-font">{{ t("字号") }}</label></div>
              <div class="opt-row-control opt-slider">
                <input id="reading-font" v-model.number="settings.fontSize" type="range" min="12" max="24">
                <span class="opt-slider-val">{{ settings.fontSize }}px</span>
              </div>
            </div>
            <div class="opt-row">
              <div class="opt-row-info"><label for="reading-height">{{ t("行高") }}</label></div>
              <div class="opt-row-control opt-slider">
                <input id="reading-height" v-model.number="settings.lineHeight" type="range" min="1.2" max="2.4" step="0.05">
                <span class="opt-slider-val">{{ settings.lineHeight }}</span>
              </div>
            </div>
            <div class="opt-row">
              <div class="opt-row-info"><label for="reading-width">{{ t("阅读宽度") }}</label></div>
              <div class="opt-row-control opt-slider">
                <input id="reading-width" v-model.number="settings.measure" type="range" min="36" max="95">
                <span class="opt-slider-val">{{ settings.measure }}ch</span>
              </div>
            </div>
            <div class="opt-row">
              <div class="opt-row-info"><label>{{ t("链接着色") }}</label></div>
              <div class="opt-row-control"><label class="opt-switch"><input v-model="settings.colorLinks" type="checkbox"><span class="opt-switch-slider"></span></label></div>
            </div>
            <div class="opt-row">
              <div class="opt-row-info"><label>{{ t("混合图片背景") }}</label></div>
              <div class="opt-row-control"><label class="opt-switch"><input v-model="settings.blendImages" type="checkbox"><span class="opt-switch-slider"></span></label></div>
            </div>
          </div>

          <div class="opt-card">
            <h2>{{ t("阅读主题") }}</h2>
            <div class="theme-grid">
              <button
                v-for="themeItem in READER_THEMES"
                :key="themeItem.id"
                type="button"
                class="theme-card"
                :class="{ selected: settings.readerTheme === themeItem.id }"
                :style="{
                  background: (isDarkResolved ? themeItem.dark : themeItem.light).bg,
                  color: (isDarkResolved ? themeItem.dark : themeItem.light).fg,
                }"
                @click="settings.readerTheme = themeItem.id"
              >
                <strong>{{ locale === "en" ? themeItem.name.en : themeItem.name.zh }}</strong>
                <span class="theme-card-date" :style="{ color: (isDarkResolved ? themeItem.dark : themeItem.light).muted }">2026-12-05</span>
                <span class="theme-card-text">Stay hungry, stay foolish. 把零碎字幕整理成清晰可检索的笔记。</span>
              </button>
            </div>
          </div>

          <div class="opt-card">
            <h2>{{ t("字幕") }} & {{ t("翻译") }}</h2>
            <div class="opt-row">
              <div class="opt-row-info"><label>{{ t("固定播放器") }}</label></div>
              <div class="opt-row-control"><label class="opt-switch"><input v-model="settings.pinPlayer" type="checkbox"><span class="opt-switch-slider"></span></label></div>
            </div>
            <div class="opt-row">
              <div class="opt-row-info"><label>{{ t("自动滚动跟随") }}</label></div>
              <div class="opt-row-control"><label class="opt-switch"><input v-model="settings.autoScroll" type="checkbox"><span class="opt-switch-slider"></span></label></div>
            </div>
            <div class="opt-row">
              <div class="opt-row-info"><label>{{ t("高亮当前字幕行") }}</label></div>
              <div class="opt-row-control"><label class="opt-switch"><input v-model="settings.highlightLine" type="checkbox"><span class="opt-switch-slider"></span></label></div>
            </div>
            <div class="opt-row">
              <div class="opt-row-info"><label>{{ t("自动校订中文字幕") }}</label></div>
              <div class="opt-row-control"><label class="opt-switch"><input v-model="settings.autoPolishChinese" type="checkbox"><span class="opt-switch-slider"></span></label></div>
            </div>
            <div class="opt-row">
              <div class="opt-row-info"><label>{{ t("译文语言") }}</label></div>
              <div class="opt-row-control">
                <select v-model="settings.targetLanguage" class="opt-select">
                  <option value="auto">{{ t("自动") }}</option>
                  <option value="zh">{{ t("中文") }}</option>
                  <option value="en">{{ t("英语") }}</option>
                </select>
              </div>
            </div>
          </div>

          <div class="opt-card">
            <h2><label for="custom-css">{{ t("自定义 CSS") }}</label></h2>
            <textarea id="custom-css" v-model="settings.customCss" class="mono" rows="4" style="margin-bottom: 12px;" placeholder=".line-content { letter-spacing: 0.01em; }"></textarea>
          </div>
        </section>

        <!-- ===================== API SERVICES (Models + Supadata + Notion API) ===================== -->
        <section v-show="activeSectionId === 'models'" class="opt-section">
          <div class="opt-card">
            <h2>{{ t("模型") }}</h2>
            <p class="opt-help">{{ t("已保存的服务商与模型，默认条目排在最前。") }}</p>

            <div class="provider-list">
              <div v-for="provider in sortedProviders" :key="provider.id" class="provider-card-wrap">
                <div class="provider-row">
                  <div class="provider-row-info">
                    <div class="provider-row-name">
                      <img class="provider-logo" :src="providerLogoUrl(provider)" alt="">
                      <strong>{{ provider.name || t("模型配置") }}</strong>
                      <span v-if="provider.id === settings.activeProvider" class="provider-badge">{{ t("默认") }}</span>
                    </div>
                    <div class="provider-row-meta">
                      <span>{{ provider.model || "—" }}</span>
                      <span>{{ provider.endpoint || "—" }}</span>
                    </div>
                  </div>
                  <div class="provider-row-actions">
                    <button v-if="provider.id !== settings.activeProvider" class="button subtle" type="button" @click="settings.activeProvider = provider.id">{{ t("设为默认") }}</button>
                    <button class="button" type="button" :disabled="busy" @click="testSpecificProvider(provider)">{{ t("测试连接") }}</button>
                    <button class="button" type="button" @click="editingProviderId = editingProviderId === provider.id ? null : provider.id">{{ t(editingProviderId === provider.id ? "收起" : "编辑") }}</button>
                    <button class="button subtle destructive" type="button" @click="removeProvider(provider.id)">{{ t("删除") }}</button>
                  </div>
                </div>

                <div v-if="editingProviderId === provider.id" class="provider-edit-panel">
                  <div class="opt-row">
                    <div class="opt-row-info"><label>{{ t("名称") }}</label></div>
                    <div class="opt-row-control"><input v-model="provider.name" class="opt-inline-input"></div>
                  </div>
                  <div class="opt-row">
                    <div class="opt-row-info"><label>{{ t("模型") }}</label></div>
                    <div class="opt-row-control"><input v-model="provider.model" class="opt-inline-input" placeholder="deepseek-v4-flash"></div>
                  </div>
                  <div class="opt-row">
                    <div class="opt-row-info"><label>{{ t("接口地址") }}</label></div>
                    <div class="opt-row-control"><input v-model="provider.endpoint" class="opt-inline-input" placeholder="https://api.deepseek.com"></div>
                  </div>
                  <div class="opt-row">
                    <div class="opt-row-info">
                      <label>API Key</label>
                      <p v-if="providerKeyUrl(provider)" class="opt-row-desc">
                        <a :href="providerKeyUrl(provider)" target="_blank" rel="noreferrer">{{ t("获取 API Key ↗") }}</a>
                      </p>
                    </div>
                    <div class="opt-row-control"><input v-model="provider.apiKey" type="password" class="opt-inline-input" autocomplete="off" spellcheck="false"></div>
                  </div>
                </div>
              </div>
            </div>

            <p class="opt-help">{{ t("从预设添加") }}</p>
            <div class="preset-grid" style="padding-bottom: 10px;">
              <button v-for="preset in PROVIDER_PRESETS" :key="preset.id" type="button" class="preset-chip" @click="addFromPreset(preset)">
                <img class="provider-logo" :src="'/providers/' + preset.id + '.svg'" alt="">
                <span>{{ preset.name }}</span>
              </button>
            </div>
          </div>

          <div v-if="settings.providers.length > 1" class="opt-card">
            <h2>{{ t("按功能指定模型") }}</h2>
            <div v-for="feat in featureOverrideFields" :key="feat.key" class="opt-row">
              <div class="opt-row-info"><label>{{ t(feat.label) }}</label></div>
              <div class="opt-row-control">
                <select v-model="settings.featureProviders[feat.key]" class="opt-select">
                  <option value="">{{ t("默认模型") }}</option>
                  <option v-for="provider in settings.providers" :key="provider.id" :value="provider.id">{{ provider.name || provider.model }}</option>
                </select>
              </div>
            </div>
          </div>

          <div class="opt-card">
            <h2>{{ t("字幕来源") }}</h2>
            <div class="opt-row">
              <div class="opt-row-info">
                <label for="supadata-key">Supadata API Key</label>
                <p class="opt-row-desc">
                  {{ t("读取 YouTube 原生字幕时使用。") }}
                  <a href="https://dash.supadata.ai/auth/sign-up" target="_blank" rel="noreferrer">{{ t("获取 API Key ↗") }}</a>
                </p>
              </div>
              <div class="opt-row-control">
                <input id="supadata-key" v-model="settings.supadataKey" type="password" class="opt-inline-input" autocomplete="off" spellcheck="false">
              </div>
            </div>
          </div>

          <!-- Notion API card (in API Services, matching original Notidian) -->
          <div class="opt-card">
            <h2>Notion API</h2>
            <div class="opt-row">
              <div class="opt-row-info">
                <label>{{ t("Notion 令牌") }}</label>
                <p class="opt-row-desc"><a href="https://www.notion.so/profile/integrations" target="_blank" rel="noreferrer">notion.so/profile/integrations ↗</a></p>
              </div>
              <div class="opt-row-control"><input v-model="settings.notionToken" type="password" class="opt-inline-input" autocomplete="off" spellcheck="false" placeholder="ntn_…"></div>
            </div>
            <div class="opt-row">
              <div class="opt-row-info"><label>{{ t("测试 Notion 连接") }}</label></div>
              <div class="opt-row-control">
                <button class="button" type="button" :disabled="busy" @click="testNotion()">{{ t("测试连接") }}</button>
              </div>
            </div>
          </div>
        </section>

        <!-- ===================== DOCUMENTATION ===================== -->
        <section v-show="activeSectionId === 'docs'" class="opt-section">
          <div class="opt-card doc-card">
            <div class="doc-content">
              <template v-for="(block, bIdx) in activeDocBlocks" :key="bIdx">
                <h2 v-if="block.type === 'h2'">
                  <template v-for="(tok, tIdx) in block.tokens" :key="tIdx">
                    <strong v-if="tok.type === 'bold'">{{ tok.text }}</strong>
                    <code v-else-if="tok.type === 'code'">{{ tok.text }}</code>
                    <a v-else-if="tok.type === 'link'" :href="tok.href" target="_blank" rel="noreferrer">{{ tok.text }}</a>
                    <template v-else>{{ tok.text }}</template>
                  </template>
                </h2>
                <h3 v-else-if="block.type === 'h3'">
                  <template v-for="(tok, tIdx) in block.tokens" :key="tIdx">{{ tok.text }}</template>
                </h3>
                <ul v-else-if="block.type === 'ul'">
                  <li v-for="(itemTokens, iIdx) in block.items" :key="iIdx">
                    <template v-for="(tok, tIdx) in itemTokens" :key="tIdx">
                      <strong v-if="tok.type === 'bold'">{{ tok.text }}</strong>
                      <code v-else-if="tok.type === 'code'">{{ tok.text }}</code>
                      <a v-else-if="tok.type === 'link'" :href="tok.href" target="_blank" rel="noreferrer">{{ tok.text }}</a>
                      <template v-else>{{ tok.text }}</template>
                    </template>
                  </li>
                </ul>
                <ol v-else-if="block.type === 'ol'">
                  <li v-for="(itemTokens, iIdx) in block.items" :key="iIdx">
                    <template v-for="(tok, tIdx) in itemTokens" :key="tIdx">
                      <strong v-if="tok.type === 'bold'">{{ tok.text }}</strong>
                      <code v-else-if="tok.type === 'code'">{{ tok.text }}</code>
                      <a v-else-if="tok.type === 'link'" :href="tok.href" target="_blank" rel="noreferrer">{{ tok.text }}</a>
                      <template v-else>{{ tok.text }}</template>
                    </template>
                  </li>
                </ol>
                <p v-else>
                  <template v-for="(tok, tIdx) in block.tokens" :key="tIdx">
                    <strong v-if="tok.type === 'bold'">{{ tok.text }}</strong>
                    <code v-else-if="tok.type === 'code'">{{ tok.text }}</code>
                    <a v-else-if="tok.type === 'link'" :href="tok.href" target="_blank" rel="noreferrer">{{ tok.text }}</a>
                    <template v-else>{{ tok.text }}</template>
                  </template>
                </p>
              </template>
            </div>
          </div>
        </section>

        <!-- ===================== HIGHLIGHTS (exact original Notidian section) ===================== -->
        <section v-show="activeSectionId === 'highlights'" class="opt-section">
          <div class="opt-card">
            <div class="opt-row">
              <div class="opt-row-info"><label>{{ t("总是显示划线") }}</label></div>
              <div class="opt-row-control"><label class="opt-switch"><input v-model="settings.alwaysShowHighlights" type="checkbox"><span class="opt-switch-slider"></span></label></div>
            </div>
            <div class="opt-row">
              <div class="opt-row-info"><label>{{ t("划线导出方式") }}</label></div>
              <div class="opt-row-control">
                <select v-model="settings.highlightBehavior" class="opt-select">
                  <option value="inline">{{ t("正文内联高亮（==文本==）") }}</option>
                  <option value="highlights-only">{{ t("仅在笔记区列出") }}</option>
                  <option value="none">{{ t("不导出划线") }}</option>
                </select>
              </div>
            </div>
            <div class="opt-row">
              <div class="opt-row-info"><label>{{ t("导出高亮") }}</label></div>
              <div class="opt-row-control">
                <button class="button" type="button" @click="exportData('notidian-highlights.json')">{{ t("导出") }}</button>
              </div>
            </div>
            <div class="opt-row">
              <div class="opt-row-info"><label for="import-highlights-file">{{ t("导入高亮") }}</label></div>
              <div class="opt-row-control">
                <label class="button" for="import-highlights-file" style="cursor: pointer;">{{ t("导入") }}</label>
                <input id="import-highlights-file" type="file" accept=".json,application/json" style="display: none;" @change="importData">
              </div>
            </div>
          </div>
        </section>

        <!-- ===================== PROMPTS ===================== -->
        <section v-show="activeSectionId === 'prompts'" class="opt-section">
          <div class="prompt-list">
            <div v-for="field in promptFields" :key="field.key" class="prompt-card">
              <div class="prompt-card-head">
                <span class="prompt-heading">{{ t(field.label) }}</span>
                <span class="prompt-file">{{ field.file }}.md</span>
                <span class="prompt-badge" :class="{ edited: isPromptEdited(field.key) }">
                  {{ t(isPromptEdited(field.key) ? "已修改" : "默认") }}
                </span>
                <button v-if="isPromptEdited(field.key)" class="button prompt-reset-btn" type="button" @click="resetPrompt(field.key)">
                  {{ t("恢复默认") }}
                </button>
              </div>
              <textarea
                class="mono"
                :value="promptTextValue(field.key)"
                :aria-label="t(field.label)"
                rows="7"
                @input="onPromptInput(field.key, ($event.target as HTMLTextAreaElement).value)"
              ></textarea>
            </div>
          </div>
        </section>

        <!-- ===================== TEMPLATES ===================== -->
        <section v-show="activeSectionId === 'templates'" class="opt-section">
          <div class="action-group" style="margin-bottom: 12px;">
            <button class="button" type="button" @click="exportTemplatesJson()">{{ t("导出模板 JSON") }}</button>
            <label class="button" style="cursor: pointer;">
              {{ t("导入模板 JSON") }}
              <input type="file" accept=".json,application/json" style="display: none;" @change="importTemplatesJson">
            </label>
            <button v-if="activeTemplate" class="button" type="button" @click="duplicateTemplate(activeTemplate)">{{ t("复制模板") }}</button>
            <button class="button subtle" type="button" @click="resetBuiltinTemplates()">{{ t("恢复内置模板") }}</button>
          </div>

          <div v-if="activeTemplate" class="opt-card">
            <h2>{{ activeTemplate.name }}</h2>
            <div class="opt-row">
              <div class="opt-row-info"><label>{{ t("名称") }}</label></div>
              <div class="opt-row-control">
                <input class="opt-inline-input" :value="activeTemplate.name" @input="updateTemplateField(activeTemplate, 'name', ($event.target as HTMLInputElement).value)">
              </div>
            </div>
            <div class="opt-row">
              <div class="opt-row-info"><label>{{ t("应用于") }}</label></div>
              <div class="opt-row-control">
                <select class="opt-select" :value="activeTemplate.source" @change="updateTemplateField(activeTemplate, 'source', ($event.target as HTMLSelectElement).value as NoteTemplate['source'])">
                  <option value="any">{{ t("全部资料") }}</option>
                  <option value="youtube">YouTube</option>
                  <option value="bilibili">{{ t("哔哩哔哩") }}</option>
                  <option value="wechat">{{ t("微信公众号") }}</option>
                </select>
              </div>
            </div>
            <div class="opt-row">
              <div class="opt-row-info"><label>{{ t("触发域名（逗号分隔）") }}</label></div>
              <div class="opt-row-control">
                <input class="opt-inline-input" :value="(activeTemplate.triggers ?? []).join(', ')" @input="updateTemplateField(activeTemplate, 'triggers', ($event.target as HTMLInputElement).value.split(/[,，]/u).map(s => s.trim()).filter(Boolean))">
              </div>
            </div>
            <div class="opt-row">
              <div class="opt-row-info"><label>{{ t("文件名格式") }}</label></div>
              <div class="opt-row-control">
                <input class="opt-inline-input" :value="activeTemplate.noteNameFormat ?? '{{title}}'" @input="updateTemplateField(activeTemplate, 'noteNameFormat', ($event.target as HTMLInputElement).value)">
              </div>
            </div>
            <div class="opt-row">
              <div class="opt-row-info"><label>{{ t("保存子目录") }}</label></div>
              <div class="opt-row-control">
                <input class="opt-inline-input" :value="activeTemplate.path ?? ''" @input="updateTemplateField(activeTemplate, 'path', ($event.target as HTMLInputElement).value)">
              </div>
            </div>
            <div style="padding: 10px 0 12px; border-top: 1px solid var(--opt-divider);">
              <label style="display: block; margin-bottom: 6px; font-weight: 650;">{{ t("Markdown 模板") }}</label>
              <textarea class="mono" :value="activeTemplate.body" rows="10" @input="updateTemplateField(activeTemplate, 'body', ($event.target as HTMLTextAreaElement).value)"></textarea>
              <p class="opt-help">
                <code v-pre>{{title}}, {{author}}, {{description}}, {{published}}, {{created}}, {{source}}, {{videoEmbed}}, {{overview}}, {{quotes}}, {{notes}}, {{userAnnotations}}, {{highlights}}, {{transcript}}, {{content}}, {{#if ...}}...{{/if}}, {{#each keyQuotes}}...{{/each}}, {{date:date:"YYYY-MM-DD"}}, {{prompt:name}}</code>
              </p>
              <div class="action-group">
                <button class="button subtle" type="button" :disabled="effectiveTemplates.findIndex(x => x.id === activeTemplate!.id) <= 0" @click="moveTemplate(effectiveTemplates.findIndex(x => x.id === activeTemplate!.id), -1)">{{ t("上移") }}</button>
                <button class="button subtle" type="button" :disabled="effectiveTemplates.findIndex(x => x.id === activeTemplate!.id) >= effectiveTemplates.length - 1" @click="moveTemplate(effectiveTemplates.findIndex(x => x.id === activeTemplate!.id), 1)">{{ t("下移") }}</button>
              </div>
            </div>
          </div>
        </section>

        <footer class="options-footer">
          <span role="status">{{ t(status) }}</span>
          <button class="button primary" :disabled="busy">{{ t("保存设置") }}</button>
        </footer>
      </form>
    </main>
  </div>
</template>
