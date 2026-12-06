import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { formatTime, isAbsoluteVaultPath, parseSource, sourceLink } from "./source";
import type { Annotation, Capture, Overview, Source } from "./source";

export interface TemplateProperty {
  name: string;
  value: string;
}

export interface NoteTemplate {
  id: string;
  name: string;
  source: "any" | Source["kind"];
  triggers?: string[];
  noteNameFormat?: string;
  path?: string;
  vault?: string;
  properties?: TemplateProperty[];
  body: string;
}

export interface ExportOptions {
  includeTranscript: boolean;
  annotations?: Annotation[];
  overview?: Overview;
  translations?: Record<string, string>;
  view?: "original" | "translated" | "bilingual";
  template?: string;
  noteTemplate?: NoteTemplate;
  locale?: "zh" | "en";
  highlightBehavior?: "inline" | "highlights-only" | "none";
  promptValues?: Record<string, string>;
  properties?: {
    title?: string;
    author?: string;
    description?: string;
    published?: string;
    created?: string;
    tags?: string[];
  };
}

export const BUILTIN_TEMPLATES: readonly NoteTemplate[] = Object.freeze([
  {
    id: "youtube-video",
    name: "YouTube 视频笔记 / YouTube video note",
    source: "youtube",
    triggers: ["youtube.com/watch", "youtu.be/"],
    noteNameFormat: "{{title}}",
    path: "Learning/Videos",
    vault: "",
    properties: [
      { name: "type", value: "video" },
      { name: "site", value: "youtube" },
      { name: "published", value: "{{published}}" },
      { name: "created", value: '{{date:date:"YYYY-MM-DD"}}' },
    ],
    body:
      "{{videoEmbed}}\n\n" +
      "{{#if overview}}## Overview\n\n{{overview}}\n\n{{/if}}" +
      "{{#if keyQuotes}}## Key quotes\n\n{{#each keyQuotes}}> {{this.quote}} ([{{this.timestamp}}]({{this.url}}))\n\n{{/each}}{{/if}}" +
      "{{#if userAnnotations}}## My annotations\n\n{{userAnnotations}}\n\n{{/if}}" +
      "{{#if notes}}## Notes\n\n{{notes}}\n\n{{/if}}" +
      "{{#if transcriptWithTimestamps}}## Transcript\n\n{{transcriptWithTimestamps}}\n{{/if}}",
  },
  {
    id: "bilibili-video",
    name: "哔哩哔哩视频笔记 / Bilibili video note",
    source: "bilibili",
    triggers: ["bilibili.com/video"],
    noteNameFormat: "{{title}}",
    path: "Learning/Videos",
    vault: "",
    properties: [
      { name: "type", value: "video" },
      { name: "site", value: "bilibili" },
      { name: "published", value: "{{published}}" },
      { name: "created", value: '{{date:date:"YYYY-MM-DD"}}' },
    ],
    body:
      "{{videoEmbed}}\n\n" +
      "{{#if overview}}## 概览\n\n{{overview}}\n\n{{/if}}" +
      "{{#if keyQuotes}}## 重点引用\n\n{{#each keyQuotes}}> {{this.quote}} ([{{this.timestamp}}]({{this.url}}))\n\n{{/each}}{{/if}}" +
      "{{#if userAnnotations}}## 我的批注\n\n{{userAnnotations}}\n\n{{/if}}" +
      "{{#if notes}}## 笔记\n\n{{notes}}\n\n{{/if}}" +
      "{{#if transcriptWithTimestamps}}## 字幕\n\n{{transcriptWithTimestamps}}\n{{/if}}",
  },
  {
    id: "wechat-article",
    name: "微信公众号笔记 / WeChat article note",
    source: "wechat",
    triggers: ["mp.weixin.qq.com/s"],
    noteNameFormat: "{{title}}",
    path: "Learning/Articles",
    vault: "",
    properties: [
      { name: "type", value: "article" },
      { name: "site", value: "wechat" },
      { name: "published", value: "{{published}}" },
      { name: "created", value: '{{date:date:"YYYY-MM-DD"}}' },
    ],
    body:
      "# {{title}}\n\n{{source}}\n\n" +
      "{{#if overview}}## 概览\n\n{{overview}}\n\n{{/if}}" +
      "{{#if notes}}## 笔记与划线\n\n{{notes}}\n\n{{/if}}" +
      "{{#if transcript}}## 正文\n\n{{transcript}}\n{{/if}}",
  },
  {
    id: "generic",
    name: "通用笔记 / Generic note",
    source: "any",
    triggers: [],
    noteNameFormat: "{{title}}",
    path: "",
    vault: "",
    properties: [
      { name: "type", value: "{{site}}" },
      { name: "created", value: '{{date:date:"YYYY-MM-DD"}}' },
    ],
    body: "# {{title}}\n\n{{source}}\n\n{{content}}",
  },
]);

export function markdownText(value: string): string {
  return value.replace(/[\\\x60*_[\]<>|~]/gu, "\\$&");
}

function cleanInline(value: string): string {
  return value.replace(/\r?\n+/gu, " ").replace(/\s+/gu, " ").trim();
}

function bullet(source: Source, text: string, startMs?: number): string {
  const prefix = startMs === undefined ? "" : "[" + formatTime(startMs) + "](" + sourceLink(source, startMs) + ") ";
  return "- " + prefix + cleanInline(text);
}

// ------------------------------------------------------------------
// Rich Template Engine (ported from Notidian lib/templates.js)
// ------------------------------------------------------------------

function lookupPath(context: Record<string, unknown>, path: string): unknown {
  const parts = String(path || "").trim().split(".");
  let current: unknown = context;
  for (const part of parts) {
    if (current === null || current === undefined || typeof current !== "object") return "";
    current = (current as Record<string, unknown>)[part];
  }
  return current === null || current === undefined ? "" : current;
}

export function formatDate(date: Date | string | number, pattern = "YYYY-MM-DD"): string {
  const value = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(value.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return String(pattern || "YYYY-MM-DD")
    .replace(/YYYY/gu, String(value.getFullYear()))
    .replace(/MM/gu, pad(value.getMonth() + 1))
    .replace(/DD/gu, pad(value.getDate()))
    .replace(/HH/gu, pad(value.getHours()))
    .replace(/mm/gu, pad(value.getMinutes()));
}

function stripQuotes(value: string): string {
  const text = String(value ?? "").trim();
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
    return text.slice(1, -1);
  }
  return text;
}

function splitTopLevel(text: string, delimiter: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let current = "";
  for (const char of text) {
    if (quote) {
      current += char;
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }
    if (char === "(" || char === "[") depth += 1;
    if (char === ")" || char === "]") depth -= 1;
    if (char === delimiter && depth <= 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  parts.push(current);
  return parts;
}

function applyFilter(rawValue: unknown, filterName: string, args: string[]): string {
  const text = rawValue === null || rawValue === undefined ? "" : String(rawValue);
  switch (filterName) {
    case "date":
      return formatDate(text ? text : new Date(), args[0] || "YYYY-MM-DD");
    case "join":
      return (Array.isArray(rawValue) ? rawValue : [text]).map((item) => String(item)).join(args[0] || ", ");
    case "slice": {
      const start = Number(args[0]) || 0;
      const end = args[1] !== undefined ? Number(args[1]) : undefined;
      return text.slice(start, end);
    }
    case "default":
      return text.trim() ? text : (args[0] ?? "");
    case "upper":
      return text.toUpperCase();
    case "lower":
      return text.toLowerCase();
    case "replace": {
      const [from = "", to = ""] = args;
      return from ? text.split(from).join(to) : text;
    }
    default:
      return text;
  }
}

function renderSegment(segment: string, context: Record<string, unknown>): string {
  return segment.replace(/\{\{([^}]+)\}\}/gu, (match, inner: string) => {
    const expression = inner.trim();
    if (!expression) return "";
    const parts = splitTopLevel(expression, ":");
    const head = (parts[0] ?? "").trim();
    if (head === "prompt") {
      const key = "prompt:" + (parts[1]?.trim() ?? "");
      const value = context[key];
      return value === null || value === undefined ? "" : String(value);
    }
    const rootKey = head.split(".")[0] ?? "";
    if (!(rootKey in context)) return match;
    let value = lookupPath(context, head);
    if (parts.length > 1) {
      const filterName = (parts[1] ?? "").trim();
      const args = parts.slice(2).map(stripQuotes);
      value = applyFilter(value, filterName, args);
    }
    return value === null || value === undefined ? "" : String(value);
  });
}

function isTruthy(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "string") return value.trim().length > 0;
  return Boolean(value);
}

export function renderTemplateBlock(template: string, context: Record<string, unknown>): string {
  let result = template;
  const eachPattern = /\{\{#each ([^}]+)\}\}([\s\S]*?)\{\{\/each\}\}/u;
  let match: RegExpExecArray | null;
  let guard = 0;
  while ((match = eachPattern.exec(result)) !== null && guard < 100) {
    guard += 1;
    const list = lookupPath(context, (match[1] ?? "").trim());
    const body = match[2] ?? "";
    const rendered = (Array.isArray(list) ? list : [])
      .map((item) => renderTemplateBlock(body, { ...context, this: item }))
      .join("");
    result = result.slice(0, match.index) + rendered + result.slice(match.index + match[0].length);
  }

  const ifPattern = /\{\{#if ([^}]+)\}\}([\s\S]*?)\{\{\/if\}\}/u;
  guard = 0;
  while ((match = ifPattern.exec(result)) !== null && guard < 100) {
    guard += 1;
    const value = lookupPath(context, (match[1] ?? "").trim());
    const body = match[2] ?? "";
    const [truthy = "", falsy = ""] = body.split("{{else}}");
    const rendered = isTruthy(value) ? truthy : falsy;
    result = result.slice(0, match.index) + renderTemplateBlock(rendered, context) + result.slice(match.index + match[0].length);
  }

  return renderSegment(result, context);
}

export function extractPromptVariables(template: string): string[] {
  const names = new Set<string>();
  const pattern = /\{\{prompt:([^}]+)\}\}/gu;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(template)) !== null) {
    const name = (match[1] ?? "").trim();
    if (name) names.add(name);
  }
  return [...names];
}

function applyInlineHighlights(text: string, highlights: Annotation[]): string {
  if (!highlights.length) return text;
  let result = text;
  const seen = new Set<string>();
  for (const item of highlights) {
    const phrase = item.text.trim();
    if (!phrase || seen.has(phrase)) continue;
    seen.add(phrase);
    const idx = result.indexOf(phrase);
    if (idx >= 0) {
      result = result.slice(0, idx) + "==" + phrase + "==" + result.slice(idx + phrase.length);
    }
  }
  return result;
}

function videoEmbedMarkdown(source: Source, title: string): string {
  if (source.kind === "youtube" || source.kind === "bilibili") {
    return "![" + cleanInline(title) + "](" + source.url + ")";
  }
  return "[" + cleanInline(title) + "](" + source.url + ")";
}

export function renderCaptureMarkdown(capture: Capture, options: ExportOptions): string {
  const source = capture.source;
  const isEn = options.locale === "en";
  const title = options.properties?.title?.trim() || capture.title;
  const author = options.properties?.author?.trim() || capture.author;
  const description = options.properties?.description?.trim() || capture.description?.trim() || "";
  const published = options.properties?.published?.trim() || capture.publishedAt?.trim() || "";
  const created = options.properties?.created?.trim() || formatDate(new Date(), "YYYY-MM-DD");
  const tags = options.properties?.tags?.filter((tag) => tag.trim()).map((tag) => tag.trim()) ?? [];
  const highlightBehavior = options.highlightBehavior ?? "inline";
  const allAnnotations = options.annotations ?? [];

  const labelMap = isEn
    ? { note: "Note", highlight: "Highlight", annotation: "Annotation" }
    : { note: "笔记", highlight: "划线", annotation: "批注" };

  const headings = isEn
    ? {
        overview: "Overview",
        quotes: "Key quotes",
        notes: "Notes & annotations",
        transcript: source.kind === "wechat" ? "Article" : "Transcript",
        openSource: "Open original source",
      }
    : {
        overview: "概览",
        quotes: "重点引用",
        notes: "笔记与批注",
        transcript: source.kind === "wechat" ? "正文" : "字幕",
        openSource: "打开原始资料",
      };

  const overview = options.overview;
  const overviewBody = overview
    ? [
        overview.summary.trim(),
        ...overview.chapters.map((chapter) => bullet(source, chapter.title + " — " + chapter.text, chapter.startMs)),
      ]
        .filter(Boolean)
        .join("\n\n")
    : "";

  const keyQuotes = (overview?.quotes ?? []).map((quote) => ({
    quote: cleanInline(quote.text),
    timestamp: quote.startMs !== undefined ? formatTime(quote.startMs) : "",
    url: sourceLink(source, quote.startMs),
  }));
  const quotes = (overview?.quotes ?? []).map((quote) => bullet(source, quote.text, quote.startMs)).join("\n");

  const visibleAnnotations = highlightBehavior === "none"
    ? allAnnotations.filter((item) => item.kind !== "highlight")
    : allAnnotations;

  const notes = visibleAnnotations
    .map((note) => {
      const label = labelMap[note.kind];
      const line = bullet(source, label + " · " + note.text + (note.quote ? " — " + note.quote : ""), note.startMs);
      if (note.imageDataUrl) {
        const alt = note.startMs !== undefined ? `screenshot ${formatTime(note.startMs)}` : "screenshot";
        return `${line}\n  ![${alt}](${note.imageDataUrl})`;
      }
      return line;
    })
    .join("\n");

  const userAnnotations = allAnnotations
    .filter((item) => item.kind === "annotation")
    .map((note) => bullet(source, note.text + (note.quote ? " — " + note.quote : ""), note.startMs))
    .join("\n");

  const highlights = allAnnotations
    .filter((item) => item.kind === "highlight")
    .map((note) => bullet(source, "==" + cleanInline(note.text) + "==", note.startMs))
    .join("\n");

  const transcript = options.includeTranscript
    ? capture.segments
        .map((segment) => {
          const translated = options.translations?.[segment.id];
          let visible = options.view === "translated" && translated ? translated : segment.text;
          if (highlightBehavior === "inline") {
            const segHighlights = allAnnotations.filter((a) => a.kind === "highlight" && a.segmentId === segment.id);
            visible = applyInlineHighlights(visible, segHighlights);
          }
          const text = options.view === "bilingual" && translated ? visible + " / " + translated : visible;
          return bullet(source, text, segment.startMs);
        })
        .join("\n")
    : "";

  const content = [
    [headings.overview, overviewBody],
    [headings.quotes, quotes],
    [headings.notes, notes],
    [headings.transcript, transcript],
  ]
    .filter(([, body]) => body)
    .map(([heading, body]) => "## " + heading + "\n\n" + body)
    .join("\n\n");

  const context: Record<string, unknown> = {
    title: cleanInline(title),
    author: cleanInline(author),
    url: source.url,
    site: source.kind,
    description: cleanInline(description),
    published,
    created,
    date: created,
    tags,
    overview: overviewBody,
    chapters: (overview?.chapters ?? []).map((c) => ({
      title: cleanInline(c.title),
      summary: cleanInline(c.text),
      text: cleanInline(c.text),
      timestamp: c.startMs !== undefined ? formatTime(c.startMs) : "",
      url: sourceLink(source, c.startMs),
    })),
    keyQuotes,
    quotes,
    notes,
    userAnnotations,
    highlights,
    transcript,
    transcriptWithTimestamps: transcript,
    content,
    source: "[" + headings.openSource + "](" + source.url + ")",
    videoEmbed: videoEmbedMarkdown(source, title),
  };

  if (options.promptValues) {
    for (const [key, value] of Object.entries(options.promptValues)) {
      context["prompt:" + key] = value;
    }
  }

  const frontmatterData: Record<string, unknown> = {
    notidian_schema: 1,
    source_type: source.kind,
    source_id: source.id,
    source_url: source.url,
    title,
    ...(author && { author }),
    ...(description && { description }),
    ...(published && { published }),
    ...(created && { created }),
    ...(tags.length && { tags }),
  };

  if (options.noteTemplate?.properties?.length) {
    for (const prop of options.noteTemplate.properties) {
      const name = prop.name.trim();
      if (!name || name === "notidian_schema" || name === "inkagentic_schema" || name === "source_id" || name === "source_type" || name === "source_url") continue;
      const rendered = renderTemplateBlock(prop.value, context).trim();
      if (rendered) frontmatterData[name] = rendered;
    }
  }

  const frontmatter = stringifyYaml(frontmatterData, { lineWidth: 0 }).trimEnd();
  const templateBody =
    options.noteTemplate?.body?.trim() ||
    options.template?.trim() ||
    "# {{title}}\n\n{{source}}\n\n{{content}}";
  const body = renderTemplateBlock(templateBody, context);
  return "---\n" + frontmatter + "\n---\n\n" + body.trim() + "\n";
}

export function renderNoteFileName(capture: Capture, options: ExportOptions): string {
  const title = options.properties?.title?.trim() || capture.title;
  const format = options.noteTemplate?.noteNameFormat?.trim();
  if (!format) return fileStem(title);
  const rendered = renderTemplateBlock(format, {
    title,
    author: options.properties?.author?.trim() || capture.author,
    site: capture.source.kind,
    date: formatDate(new Date(), "YYYY-MM-DD"),
    published: options.properties?.published?.trim() || capture.publishedAt?.trim() || "",
  });
  return fileStem(rendered || title);
}

function getFrontmatter(markdown: string): Record<string, unknown> | null {
  const match = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/u.exec(markdown.slice(0, 32_768));
  if (!match) return null;
  try {
    const parsed: unknown = parseYaml(match[1] ?? "", { maxAliasCount: 0, strict: true });
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function readSource(markdown: string): Source | null {
  const data = getFrontmatter(markdown);
  if (!data) return null;
  const schema = data.notidian_schema ?? data.inkagentic_schema;
  if (schema !== undefined && schema !== 1) return null;
  const url = data.source_url ?? data.url;
  if (typeof url !== "string") return null;
  const source = parseSource(url);
  if (!source) return null;
  if (schema === 1 && (data.source_id !== source.id || data.source_type !== source.kind)) return null;
  if (schema === undefined && typeof data.site === "string" && data.site.trim() && data.site !== source.kind) return null;
  return source;
}

export function fileStem(title: string): string {
  return (
    title
      .replace(/[\\/:*?"<>|[\]#^\u0000-\u001f]/gu, " ")
      .replace(/\s+/gu, " ")
      .trim()
      .replace(/^\.+|\.+$/gu, "")
      .slice(0, 110)
      .trim() || "Notidian 笔记"
  );
}

export function makeObsidianUri(file: string, vault?: string, silent = false): string {
  const trimmedVault = vault?.trim() ?? "";
  if (trimmedVault && isAbsoluteVaultPath(trimmedVault)) {
    throw new Error("Obsidian 库名请填写库名称而非本机绝对路径");
  }
  const query: [string, string][] = [
    ["file", file],
    ["clipboard", "true"],
  ];
  if (trimmedVault) query.push(["vault", trimmedVault]);
  if (silent) query.push(["silent", "true"]);
  return "obsidian://new?" + query.map(([key, value]) => key + "=" + encodeURIComponent(value)).join("&");
}

export type MergeResult =
  | { status: "applied"; markdown: string }
  | { status: "already-applied" | "stale"; markdown: string };

export function appendSuggestion(
  current: string,
  expected: string,
  suggestion: { id: string; addition: string; links: string[] },
  locale: "zh" | "en" = "zh",
): MergeResult {
  if (!/^[\w-]{1,100}$/u.test(suggestion.id)) throw new Error("建议标识无效");
  const marker = "<!-- notidian:" + suggestion.id + " -->";
  const legacyMarker = "<!-- inkagentic:" + suggestion.id + " -->";
  if (current.includes(marker) || current.includes(legacyMarker)) return { status: "already-applied", markdown: current };
  if (current !== expected) return { status: "stale", markdown: current };
  // Preserve legitimate Markdown formatting (lists, bold, wikilinks) while stripping HTML comments/frontmatter fences
  const bodyText = suggestion.addition
    .replace(/\r\n/gu, "\n")
    .replace(/<!--[\s\S]*?-->/gu, "")
    .replace(/^---[ \t]*$/gmu, "—")
    .trim();
  const label = locale === "en" ? "Sources · " : "来源 · ";
  const sources = suggestion.links.length ? "\n\n" + label + suggestion.links.join(" · ") : "";
  return { status: "applied", markdown: current.trimEnd() + "\n\n" + marker + "\n" + bodyText + sources + "\n" };
}
