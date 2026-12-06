import { openDB } from "idb";
import type { DBSchema } from "idb";
import { BUILTIN_TEMPLATES, PROVIDER_PRESETS, modelEndpoint, parseSource } from "@notidian/core";
import { legacyRecords, object } from "./legacy";
import type { Annotation, Capture, NoteTemplate, Overview } from "@notidian/core";
import type { PromptKey } from "./prompts";

export interface Provider {
  id: string;
  name: string;
  endpoint: string;
  model: string;
  apiKey: string;
  apiKeyRequired?: boolean;
}

export type NamedTemplate = NoteTemplate;

export type ReaderThemeId =
  | "default"
  | "lagoon"
  | "indigo"
  | "violet"
  | "magenta"
  | "coral"
  | "amber"
  | "honey"
  | "mint";

export interface ReaderThemePalette {
  bg: string;
  fg: string;
  muted: string;
  link: string;
}

export interface ReaderThemeDefinition {
  id: ReaderThemeId;
  name: { zh: string; en: string };
  light: ReaderThemePalette;
  dark: ReaderThemePalette;
}

export const READER_THEMES: readonly ReaderThemeDefinition[] = Object.freeze([
  {
    id: "default",
    name: { en: "Default", zh: "默认" },
    light: { bg: "#ffffff", fg: "#1e293b", muted: "#64748b", link: "#3b82f6" },
    dark: { bg: "#14171f", fg: "#eef2f8", muted: "#94a3b8", link: "#3b82f6" },
  },
  {
    id: "lagoon",
    name: { en: "Lagoon", zh: "九寨蓝" },
    light: { bg: "#d7f9fd", fg: "#2f7d95", muted: "#5a97aa", link: "#2f7d95" },
    dark: { bg: "#19292e", fg: "#dbe3e6", muted: "#89a1a9", link: "#9acfdf" },
  },
  {
    id: "indigo",
    name: { en: "Indigo", zh: "青海湖" },
    light: { bg: "#dee9fc", fg: "#2f5bd7", muted: "#6c8ce0", link: "#2f5bd7" },
    dark: { bg: "#161d31", fg: "#d9dde8", muted: "#848fae", link: "#90a7ea" },
  },
  {
    id: "violet",
    name: { en: "Violet", zh: "贺兰紫" },
    light: { bg: "#f1e8fd", fg: "#7e33d9", muted: "#9c70d6", link: "#7e33d9" },
    dark: { bg: "#221631", fg: "#e0d9e8", muted: "#9784ae", link: "#b88fea" },
  },
  {
    id: "magenta",
    name: { en: "Magenta", zh: "品红" },
    light: { bg: "#d6498f", fg: "#ffffff", muted: "#f6cde1", link: "#ffffff" },
    dark: { bg: "#2e1522", fg: "#f5e3ee", muted: "#a87b95", link: "#f0a8cc" },
  },
  {
    id: "coral",
    name: { en: "Coral", zh: "珊瑚红" },
    light: { bg: "#f9e3e2", fg: "#c03a30", muted: "#c9746e", link: "#c03a30" },
    dark: { bg: "#2f1a18", fg: "#e7dbda", muted: "#ab8987", link: "#e49a95" },
  },
  {
    id: "amber",
    name: { en: "Amber", zh: "琥珀" },
    light: { bg: "#fceed8", fg: "#d3601f", muted: "#cc8657", link: "#d3601f" },
    dark: { bg: "#322015", fg: "#e8ded8", muted: "#b09382", link: "#eeaf8b" },
  },
  {
    id: "honey",
    name: { en: "Honey", zh: "蜜糖黄" },
    light: { bg: "#fdf9c9", fg: "#9a6f1e", muted: "#b59b52", link: "#9a6f1e" },
    dark: { bg: "#302817", fg: "#e7e3da", muted: "#ac9f86", link: "#e6ca93" },
  },
  {
    id: "mint",
    name: { en: "Mint", zh: "薄荷绿" },
    light: { bg: "#e2fbe8", fg: "#2e7d38", muted: "#68a572", link: "#2e7d38" },
    dark: { bg: "#1c2c1e", fg: "#dce5dd", muted: "#8ca68f", link: "#9fdba6" },
  },
]);

export interface Preferences {
  supadataKey: string;
  providers: Provider[];
  activeProvider: string;
  featureProviders: Partial<Record<PromptKey, string>>;
  obsidianVault: string;
  obsidianFolder: string;
  obsidianSilent: boolean;
  defaultSyncTarget: "ask" | "obsidian" | "notion";
  notionToken: string;
  notionParent: string;
  template: string;
  templates: NamedTemplate[];
  hiddenTemplates: string[];
  templateOrder: string[];
  interfaceLanguage: "system" | "zh" | "en";
  theme: "system" | "light" | "dark";
  readerTheme: ReaderThemeId;
  fontFamily: "sans" | "serif";
  fontSize: number;
  lineHeight: number;
  measure: number;
  accent: string;
  colorLinks: boolean;
  blendImages: boolean;
  pinPlayer: boolean;
  autoScroll: boolean;
  highlightLine: boolean;
  customCss: string;
  highlightBehavior: "inline" | "highlights-only" | "none";
  alwaysShowHighlights: boolean;
  autoPolishChinese: boolean;
  showVideoChapterBar: boolean;
  autoGenerateChapters: boolean;
  targetLanguage: "auto" | "zh" | "en";
  promptOverrides: Partial<Record<PromptKey, string>>;
}

const defaultDeepseek = PROVIDER_PRESETS[0]!;

export const initialPreferences: Preferences = {
  supadataKey: "",
  providers: [
    {
      id: defaultDeepseek.id,
      name: defaultDeepseek.name,
      endpoint: defaultDeepseek.endpoint,
      model: defaultDeepseek.model,
      apiKey: "",
      apiKeyRequired: defaultDeepseek.apiKeyRequired,
    },
  ],
  activeProvider: "deepseek",
  featureProviders: {},
  obsidianVault: "",
  obsidianFolder: "",
  obsidianSilent: false,
  defaultSyncTarget: "ask",
  notionToken: "",
  notionParent: "",
  template: "",
  templates: [],
  hiddenTemplates: [],
  templateOrder: [],
  interfaceLanguage: "system",
  theme: "system",
  readerTheme: "default",
  fontFamily: "sans",
  fontSize: 16,
  lineHeight: 1.7,
  measure: 70,
  accent: "#3b82f6",
  colorLinks: true,
  blendImages: false,
  pinPlayer: true,
  autoScroll: true,
  highlightLine: true,
  customCss: "",
  highlightBehavior: "inline",
  alwaysShowHighlights: true,
  autoPolishChinese: true,
  showVideoChapterBar: true,
  autoGenerateChapters: false,
  targetLanguage: "auto",
  promptOverrides: {},
};

const settingsKey = "notidian-settings";
const legacySettingsKey = "inkagentic-settings";

export async function readPreferences(): Promise<Preferences> {
  const bag = await chrome.storage.local.get([settingsKey, legacySettingsKey]);
  const stored = (bag[settingsKey] ?? bag[legacySettingsKey]) as Partial<Preferences> | undefined;
  // Migrate legacy Notidian default purple (#7c5cf0) to unified brand blue (#3b82f6)
  const accent =
    stored?.accent && stored.accent.toLowerCase() !== "#7c5cf0"
      ? stored.accent
      : initialPreferences.accent;
  return {
    ...structuredClone(initialPreferences),
    ...stored,
    accent,
    featureProviders: { ...initialPreferences.featureProviders, ...(stored?.featureProviders ?? {}) },
    promptOverrides: { ...initialPreferences.promptOverrides, ...(stored?.promptOverrides ?? {}) },
  };
}

export async function savePreferences(settings: Preferences): Promise<void> {
  await chrome.storage.local.set({ [settingsKey]: settings });
}

export function listEffectiveTemplates(settings?: Partial<Preferences>): NamedTemplate[] {
  const hidden = new Set(settings?.hiddenTemplates ?? []);
  const user = settings?.templates ?? [];
  const builtins = BUILTIN_TEMPLATES.filter((b) => !hidden.has(b.id) && !user.some((u) => u.id === b.id));
  const merged = [...user, ...builtins];
  const order = settings?.templateOrder ?? [];
  if (!order.length) return merged;
  const rank = new Map(order.map((id, idx) => [id, idx]));
  return merged
    .map((tpl, idx) => ({ tpl, idx }))
    .sort((a, b) => {
      const ra = rank.get(a.tpl.id) ?? Infinity;
      const rb = rank.get(b.tpl.id) ?? Infinity;
      return ra !== rb ? ra - rb : a.idx - b.idx;
    })
    .map(({ tpl }) => tpl);
}

export interface CaptureRecord {
  id: string;
  capture: Capture;
  updatedAt: number;
  annotations: Annotation[];
  translations: Record<string, Record<string, string>>;
  overview?: Overview;
  polished?: Record<string, string>;
  properties?: {
    title?: string;
    author?: string;
    description?: string;
    published?: string;
    created?: string;
    tags?: string[];
  };
  descriptionAutogenerated?: boolean;
  view?: { mode: "original" | "translated" | "bilingual"; scroll: number };
}

export interface AiTaskState {
  id: string;
  sourceId?: string;
  task: string;
  status: "running" | "interrupted" | "failed";
  startedAt: number;
  error?: string;
}

interface CaptureDatabase extends DBSchema {
  captures: { key: string; value: CaptureRecord };
  jobs: { key: string; value: { id: string; providerId: string; updatedAt: number; language?: string; original?: string } };
  tasks: { key: string; value: AiTaskState };
}

export const CACHE_MAX_UNANNOTATED = 20;
export const CACHE_TTL_MS = 30 * 86_400_000;

let database: ReturnType<typeof openDatabase> | undefined;
function openDatabase() {
  return openDB<CaptureDatabase>("notidian", 2, {
    upgrade(db) {
      if (!db.objectStoreNames.contains("captures")) {
        db.createObjectStore("captures", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("jobs")) {
        db.createObjectStore("jobs", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("tasks")) {
        db.createObjectStore("tasks", { keyPath: "id" });
      }
    },
  });
}
function db() {
  return (database ??= openDatabase().catch((error: unknown) => {
    database = undefined;
    throw error;
  }));
}

export async function getRecord(id: string) {
  return (await db()).get("captures", id);
}
export async function listRecords() {
  return (await db()).getAll("captures");
}
export async function readJob(id: string) {
  return (await db()).get("jobs", id);
}
export async function saveJob(job: CaptureDatabase["jobs"]["value"]) {
  await (await db()).put("jobs", job);
}
export async function deleteJob(id: string) {
  await (await db()).delete("jobs", id);
}
export async function saveTaskState(task: AiTaskState) {
  await (await db()).put("tasks", task);
}
export async function deleteTaskState(id: string) {
  await (await db()).delete("tasks", id);
}
export async function listTaskStates() {
  return (await db()).getAll("tasks");
}

/**
 * Evicts expired or overflow unannotated captures while preserving all records that contain
 * durable user notes, highlights, or annotations.
 */
export async function evictStaleCache(
  maxUnannotated = CACHE_MAX_UNANNOTATED,
  ttlMs = CACHE_TTL_MS,
): Promise<number> {
  const databaseInstance = await db();
  const now = Date.now();
  const tx = databaseInstance.transaction(["captures", "jobs"], "readwrite");
  const allCaptures = await tx.objectStore("captures").getAll();
  const unannotated = allCaptures
    .filter((rec) => !rec.annotations.length)
    .sort((a, b) => b.updatedAt - a.updatedAt);

  let removed = 0;
  for (let i = 0; i < unannotated.length; i += 1) {
    const rec = unannotated[i]!;
    if (i >= maxUnannotated || (rec.updatedAt > 0 && now - rec.updatedAt > ttlMs)) {
      await tx.objectStore("captures").delete(rec.id);
      removed += 1;
    }
  }

  const allJobs = await tx.objectStore("jobs").getAll();
  for (const job of allJobs) {
    if (now - job.updatedAt > 15 * 60_000) {
      await tx.objectStore("jobs").delete(job.id);
    }
  }

  await tx.done;
  return removed;
}

/**
 * Clears re-fetchable transcript/translation/polish caches without touching user notes/highlights/annotations.
 */
export async function clearTranscriptCache(): Promise<{ removedCaptures: number; prunedCaptures: number }> {
  const databaseInstance = await db();
  const tx = databaseInstance.transaction(["captures", "jobs", "tasks"], "readwrite");
  const all = await tx.objectStore("captures").getAll();
  let removedCaptures = 0;
  let prunedCaptures = 0;
  for (const rec of all) {
    if (!rec.annotations.length) {
      await tx.objectStore("captures").delete(rec.id);
      removedCaptures += 1;
    } else {
      rec.translations = {};
      rec.polished = {};
      delete rec.overview;
      rec.updatedAt = 0; // Forces transcript re-fetch on next open while keeping annotations
      await tx.objectStore("captures").put(rec);
      prunedCaptures += 1;
    }
  }
  await tx.objectStore("jobs").clear();
  await tx.objectStore("tasks").clear();
  await tx.done;
  return { removedCaptures, prunedCaptures };
}

export async function saveCapture(capture: Capture): Promise<CaptureRecord> {
  const transaction = (await db()).transaction("captures", "readwrite");
  const current = await transaction.store.get(capture.source.id);
  const record: CaptureRecord = {
    annotations: [],
    translations: {},
    ...current,
    id: capture.source.id,
    capture,
    updatedAt: Date.now(),
  };
  if (
    current &&
    (current.capture.segments.length !== capture.segments.length ||
      current.capture.segments.some(
        (segment, index) =>
          segment.id !== capture.segments[index]?.id || segment.text !== capture.segments[index]?.text,
      ))
  ) {
    record.annotations = record.annotations.map((note) => {
      if (
        capture.segments.some(
          (segment) => segment.id === note.segmentId && (note.kind !== "highlight" || segment.text.includes(note.text)),
        )
      ) {
        return note;
      }
      const excerpt = note.kind === "highlight" ? note.text : note.quote;
      const matched = excerpt
        ? capture.segments.find(
            (segment) =>
              segment.text.includes(excerpt) && Math.abs((segment.startMs ?? 0) - (note.startMs ?? 0)) < 15_000,
          )
        : undefined;
      const anchor =
        matched ?? capture.segments.findLast((segment) => (segment.startMs ?? Infinity) <= (note.startMs ?? -1));
      return { ...note, segmentId: anchor?.id };
    });
    record.translations = {};
    record.polished = {};
    delete record.overview;
  }
  await transaction.store.put(record);
  await transaction.done;
  void evictStaleCache().catch(() => undefined);
  return record;
}

export async function updateRecord(id: string, update: (record: CaptureRecord) => void): Promise<CaptureRecord> {
  const transaction = (await db()).transaction("captures", "readwrite");
  const record = await transaction.store.get(id);
  if (!record) throw new Error("找不到来源记录");
  update(record);
  await transaction.store.put(record);
  await transaction.done;
  return record;
}

export function publicPreferences(settings: Preferences) {
  const { supadataKey: _supadataKey, notionToken: _notionToken, providers, ...preferences } = settings;
  return {
    ...preferences,
    providers: providers.map(({ id, name, endpoint, model, apiKeyRequired }) => ({
      id,
      name,
      endpoint,
      model,
      ...(typeof apiKeyRequired === "boolean" && { apiKeyRequired }),
    })),
  };
}

export async function exportBackup(): Promise<string> {
  return JSON.stringify(
    {
      schema: 1,
      kind: "notidian-backup",
      settings: publicPreferences(await readPreferences()),
      captures: await listRecords(),
    },
    null,
    2,
  );
}

const LEGACY_PROMPT_KEY_MAP: Record<string, PromptKey> = {
  "analysis.md#System prompt": "overview",
  "translation.md#Transcript batch translation": "translate",
  "explain.md#System prompt": "explain",
  "translation.md#Chinese transcript polish": "polish",
  "note-cleanup.md#System prompt": "note",
};

const VALID_READER_THEMES = new Set<string>(READER_THEMES.map((t) => t.id));

function splitLegacyVault(rawVault: string, rawFolder: string): { vault: string; folder: string } {
  const cleanVault = rawVault.trim().replace(/^\/+|\/+$/gu, "");
  const cleanFolder = rawFolder.trim().replace(/^\/+|\/+$/gu, "");
  if (cleanFolder || !cleanVault.includes("/")) {
    return { vault: cleanVault, folder: cleanFolder };
  }
  const [vault = "", ...rest] = cleanVault.split("/");
  return { vault, folder: rest.join("/") };
}

export function importPreferences(raw: unknown, current: Preferences): Preferences {
  const incoming = object(raw);
  const sync = object(incoming.sync);
  const reader = object(incoming.reader);
  const appearance = object(incoming.appearance);
  const highlight = object(incoming.highlight);
  const string = (value: unknown, fallback: string) => (typeof value === "string" ? value.slice(0, 20_000) : fallback);
  const bool = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);
  const number = (value: unknown, fallback: number, min: number, max: number) =>
    typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

  const providers = Array.isArray(incoming.providers)
    ? incoming.providers.flatMap((item): Provider[] => {
        const provider = object(item);
        const endpoint = string(provider.endpoint ?? provider.baseUrl, "");
        const model = string(provider.model, "");
        const id = string(provider.id, "");
        if (!endpoint || !model || !id) return [];
        try {
          modelEndpoint(endpoint);
        } catch {
          return [];
        }
        // Never import credentials from backup files; retain local key if endpoint matches
        const apiKey = current.providers.find((stored) => stored.id === id && stored.endpoint === endpoint)?.apiKey ?? "";
        return [
          {
            id,
            endpoint,
            model,
            apiKey,
            name: string(provider.name, model),
            ...(typeof provider.apiKeyRequired === "boolean" && { apiKeyRequired: provider.apiKeyRequired }),
          },
        ];
      })
    : current.providers;

  const requested = incoming.activeProvider ?? incoming.activeProviderId;
  const activeProvider = providers.find((provider) => provider.id === requested)?.id ?? providers[0]?.id ?? "";

  const rawFeatureProviders = object(incoming.featureProviders);
  const featureProviders: Preferences["featureProviders"] = { ...current.featureProviders };
  const legacyFeatureMap: Record<string, PromptKey> = {
    analysis: "overview",
    translation: "translate",
    explain: "explain",
    noteCleanup: "note",
    overview: "overview",
    translate: "translate",
    polish: "polish",
    note: "note",
    description: "description",
  };
  for (const [k, v] of Object.entries(rawFeatureProviders)) {
    const mapped = legacyFeatureMap[k];
    if (mapped && typeof v === "string" && providers.some((p) => p.id === v)) {
      featureProviders[mapped] = v;
    }
  }

  const theme = incoming.theme ?? appearance.theme;
  const readerThemeRaw = incoming.readerTheme ?? reader.theme;
  const readerTheme: ReaderThemeId =
    typeof readerThemeRaw === "string" && VALID_READER_THEMES.has(readerThemeRaw)
      ? (readerThemeRaw as ReaderThemeId)
      : current.readerTheme;

  const fontFamilyRaw = incoming.fontFamily ?? reader.fontFamily;
  const fontFamily: "sans" | "serif" =
    fontFamilyRaw === "serif" || fontFamilyRaw === "sans" ? fontFamilyRaw : current.fontFamily;

  const targetLanguage = incoming.targetLanguage;
  const accentRaw = incoming.accent ?? reader.color;
  const overrides = object(incoming.promptOverrides);
  const promptOverrides: Preferences["promptOverrides"] = { ...current.promptOverrides };
  for (const key of ["overview", "translate", "explain", "polish", "note", "description"] as const) {
    if (typeof overrides[key] === "string") promptOverrides[key] = string(overrides[key], "");
  }
  for (const [legacyKey, mappedKey] of Object.entries(LEGACY_PROMPT_KEY_MAP)) {
    if (typeof overrides[legacyKey] === "string") promptOverrides[mappedKey] = string(overrides[legacyKey], "");
  }

  const interfaceLanguageRaw = incoming.interfaceLanguage ?? incoming.language;
  const interfaceLanguage: Preferences["interfaceLanguage"] =
    interfaceLanguageRaw === "system" || interfaceLanguageRaw === "zh" || interfaceLanguageRaw === "en"
      ? interfaceLanguageRaw
      : interfaceLanguageRaw === "zh-CN"
        ? "zh"
        : current.interfaceLanguage;

  const templates = Array.isArray(incoming.templates)
    ? incoming.templates.flatMap((value): NamedTemplate[] => {
        const item = object(value);
        const id = string(item.id, "");
        const name = string(item.name, "");
        const body = string(item.body ?? item.noteContentFormat, "");
        const source = item.source;
        const triggers = Array.isArray(item.triggers)
          ? item.triggers.filter((t): t is string => typeof t === "string" && t.trim().length > 0)
          : undefined;
        const inferredSource: NamedTemplate["source"] =
          source === "youtube" || source === "bilibili" || source === "wechat"
            ? source
            : triggers?.some((t) => t.includes("youtube"))
              ? "youtube"
              : triggers?.some((t) => t.includes("bilibili"))
                ? "bilibili"
                : triggers?.some((t) => t.includes("weixin"))
                  ? "wechat"
                  : "any";
        const properties = Array.isArray(item.properties)
          ? item.properties.flatMap((p) => {
              const prop = object(p);
              const propName = string(prop.name, "").trim();
              return propName ? [{ name: propName, value: string(prop.value, "") }] : [];
            })
          : undefined;
        return id && name && body
          ? [
              {
                id,
                name,
                body,
                source: inferredSource,
                ...(triggers?.length && { triggers }),
                ...(typeof item.noteNameFormat === "string" && { noteNameFormat: item.noteNameFormat }),
                ...(typeof item.path === "string" && { path: item.path }),
                ...(typeof item.vault === "string" && { vault: item.vault }),
                ...(properties?.length && { properties }),
              },
            ]
          : [];
      })
    : current.templates;

  const rawVault = string(incoming.obsidianVault ?? sync.obsidianVault, current.obsidianVault);
  const rawFolder = string(incoming.obsidianFolder, current.obsidianFolder);
  const { vault: obsidianVault, folder: obsidianFolder } = splitLegacyVault(rawVault, rawFolder);

  const defaultSyncTargetRaw = incoming.defaultSyncTarget ?? sync.defaultTarget;
  const defaultSyncTarget: Preferences["defaultSyncTarget"] =
    defaultSyncTargetRaw === "obsidian" || defaultSyncTargetRaw === "notion" || defaultSyncTargetRaw === "ask"
      ? defaultSyncTargetRaw
      : current.defaultSyncTarget;

  const highlightBehaviorRaw = incoming.highlightBehavior ?? highlight.behavior;
  const highlightBehavior: Preferences["highlightBehavior"] =
    highlightBehaviorRaw === "inline" || highlightBehaviorRaw === "highlights-only" || highlightBehaviorRaw === "none"
      ? highlightBehaviorRaw
      : current.highlightBehavior;

  const notionParent = string(incoming.notionParent ?? sync.notionParentUrl, current.notionParent);
  const hiddenTemplates = Array.isArray(incoming.hiddenTemplates)
    ? incoming.hiddenTemplates.filter((id): id is string => typeof id === "string")
    : current.hiddenTemplates;
  const templateOrder = Array.isArray(incoming.templateOrder)
    ? incoming.templateOrder.filter((id): id is string => typeof id === "string")
    : current.templateOrder;

  return {
    ...current,
    providers,
    activeProvider,
    featureProviders,
    promptOverrides,
    notionParent,
    templates,
    hiddenTemplates,
    templateOrder,
    interfaceLanguage,
    obsidianVault,
    obsidianFolder,
    obsidianSilent: bool(incoming.obsidianSilent ?? sync.obsidianSilent, current.obsidianSilent),
    defaultSyncTarget,
    template: string(incoming.template, current.template),
    theme: theme === "light" || theme === "dark" || theme === "system" ? theme : current.theme,
    readerTheme,
    fontFamily,
    targetLanguage:
      targetLanguage === "zh" || targetLanguage === "en" || targetLanguage === "auto"
        ? targetLanguage
        : current.targetLanguage,
    accent: typeof accentRaw === "string" && /^#[0-9a-f]{6}$/iu.test(accentRaw) ? accentRaw : current.accent,
    fontSize: number(incoming.fontSize ?? reader.fontSize, current.fontSize, 12, 24),
    lineHeight: number(incoming.lineHeight ?? reader.lineHeight, current.lineHeight, 1.2, 2.4),
    measure: number(incoming.measure ?? reader.lineWidth, current.measure, 36, 95),
    colorLinks: bool(incoming.colorLinks ?? reader.colorLinks, current.colorLinks),
    blendImages: bool(incoming.blendImages ?? reader.blendImages, current.blendImages),
    pinPlayer: bool(incoming.pinPlayer ?? reader.pinPlayer, current.pinPlayer),
    autoScroll: bool(incoming.autoScroll ?? reader.autoScroll, current.autoScroll),
    highlightLine: bool(incoming.highlightLine ?? reader.highlightLine, current.highlightLine),
    customCss: string(incoming.customCss ?? reader.customCss, current.customCss),
    highlightBehavior,
    alwaysShowHighlights: bool(incoming.alwaysShowHighlights ?? highlight.alwaysShow, current.alwaysShowHighlights),
    autoPolishChinese: bool(incoming.autoPolishChinese, current.autoPolishChinese),
    showVideoChapterBar: bool(incoming.showVideoChapterBar, current.showVideoChapterBar),
    autoGenerateChapters: bool(incoming.autoGenerateChapters, current.autoGenerateChapters),
  };
}

function validateRecord(record: CaptureRecord): CaptureRecord {
  const source = parseSource(record?.capture?.source?.url ?? "");
  if (
    !source ||
    record.id !== source.id ||
    typeof record.capture.title !== "string" ||
    !Array.isArray(record.capture.segments) ||
    !Array.isArray(record.annotations) ||
    record.capture.segments.some((part) => !part || typeof part.id !== "string" || typeof part.text !== "string") ||
    record.annotations.some(
      (note) =>
        !note ||
        typeof note.id !== "string" ||
        typeof note.text !== "string" ||
        !["note", "highlight", "annotation"].includes(note.kind),
    )
  ) {
    throw new Error("备份含无效资料");
  }
  const translations: Record<string, Record<string, string>> = {};
  for (const [lang, entries] of Object.entries(object(record.translations))) {
    if (lang === "zh" || lang === "en") {
      translations[lang] = Object.fromEntries(
        Object.entries(object(entries)).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
      );
    }
  }
  const overview =
    record.overview &&
    typeof record.overview.summary === "string" &&
    Array.isArray(record.overview.chapters) &&
    record.overview.chapters.every((chapter) => typeof chapter?.title === "string" && typeof chapter?.text === "string") &&
    Array.isArray(record.overview.quotes) &&
    record.overview.quotes.every((quote) => typeof quote?.text === "string")
      ? record.overview
      : undefined;
  return { ...record, id: source.id, capture: { ...record.capture, source }, translations, overview };
}

export async function importBackup(raw: string): Promise<number> {
  const backup = object(JSON.parse(raw));
  const versioned =
    (backup.kind === "notidian-backup" || backup.kind === "inkagentic-backup") &&
    backup.schema === 1 &&
    Array.isArray(backup.captures);
  const legacy =
    backup.kind === "notidian-highlights" ||
    backup.kind === "notidian-settings" ||
    Array.isArray(backup.ntd_notes) ||
    Array.isArray(backup.ytd_notes) ||
    "ntd_reader_highlights" in backup ||
    "ntd_annotations" in backup;
  if (!versioned && !legacy) throw new Error("备份格式无效");
  const records = versioned ? (backup.captures as CaptureRecord[]).map(validateRecord) : legacyRecords(backup);
  const settingFields = backup.settings ?? backup.ntd_settings;
  const settings = settingFields ? importPreferences(settingFields, await readPreferences()) : undefined;
  const transaction = (await db()).transaction("captures", "readwrite");
  for (const restored of records) {
    const current = await transaction.store.get(restored.id);
    if (!current) {
      await transaction.store.put(restored);
      continue;
    }
    const local = new Map(current.annotations.map((note) => [note.id, note]));
    for (const note of restored.annotations) {
      if (!local.has(note.id)) local.set(note.id, note);
    }
    current.annotations = [...local.values()];
    if (!current.capture.segments.length && restored.capture.segments.length) current.capture = restored.capture;
    if (!current.overview && restored.overview) current.overview = restored.overview;
    if (restored.properties) current.properties = { ...restored.properties, ...current.properties };
    await transaction.store.put(current);
  }
  await transaction.done;
  if (settings) await savePreferences(settings);
  return records.length;
}
