import { parseSource, segmentId } from "@notidian/core";
import type { Annotation, Overview, Segment, Source } from "@notidian/core";
import type { CaptureRecord } from "./storage";

type ObjectMap = Record<string, unknown>;
export function object(value: unknown): ObjectMap {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as ObjectMap) : {};
}

export function legacySource(key: string): Source | null {
  const trimmed = key.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("https://")) return parseSource(trimmed);
  if (/^[\w-]{11}$/u.test(trimmed)) return parseSource("https://www.youtube.com/watch?v=" + trimmed);
  const bilibili = /^(BV[0-9A-Za-z]{10})(?:_p(\d+))?(?:_p\d+)?$/u.exec(trimmed);
  if (bilibili) return parseSource("https://www.bilibili.com/video/" + bilibili[1] + "?p=" + (bilibili[2] ?? "1"));
  if (trimmed.startsWith("wechat:")) {
    const rest = trimmed.slice("wechat:".length);
    const parts = rest.split(":");
    if (parts.length >= 3) {
      const url = new URL("https://mp.weixin.qq.com/s");
      url.searchParams.set("__biz", decodeURIComponent(parts[0]!));
      url.searchParams.set("mid", decodeURIComponent(parts[1]!));
      url.searchParams.set("idx", decodeURIComponent(parts[2]!));
      if (parts[3]) url.searchParams.set("sn", decodeURIComponent(parts[3]));
      return parseSource(url.href);
    }
    if (/^[\w-]+$/u.test(rest)) return parseSource("https://mp.weixin.qq.com/s/" + rest);
  }
  if (trimmed.includes("__biz=")) {
    return parseSource("https://mp.weixin.qq.com/s?" + trimmed.replace(/^\?/u, ""));
  }
  if (/^[\w-]{12,}$/u.test(trimmed)) return parseSource("https://mp.weixin.qq.com/s/" + trimmed);
  return null;
}

function milliseconds(seconds: unknown): number | undefined {
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds * 1_000) : undefined;
}
function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function legacyOverview(raw: unknown): Overview | undefined {
  const analysis = object(raw);
  const chapters = Array.isArray(analysis.chapters)
    ? analysis.chapters.flatMap((entry) => {
        const item = object(entry);
        const title = text(item.title).trim();
        const body = text(item.summary ?? item.text).trim();
        if (!title && !body) return [];
        return [{ title, text: body, startMs: milliseconds(item.timestampSeconds ?? item.start) }];
      })
    : [];
  const quotes = Array.isArray(analysis.keyQuotes ?? analysis.quotes)
    ? ((analysis.keyQuotes ?? analysis.quotes) as unknown[]).flatMap((entry) => {
        const item = object(entry);
        const quote = text(item.quote ?? item.text).trim();
        if (!quote) return [];
        return [{ text: quote, startMs: milliseconds(item.timestampSeconds ?? item.start) }];
      })
    : [];
  const summary = text(analysis.summary).trim();
  if (!summary && !chapters.length && !quotes.length) return undefined;
  return { summary, chapters, quotes };
}

export function legacyRecords(payload: ObjectMap): CaptureRecord[] {
  const records = new Map<string, CaptureRecord>();
  function ensure(source: Source): CaptureRecord {
    const current = records.get(source.id);
    if (current) return current;
    const result: CaptureRecord = {
      id: source.id,
      updatedAt: 0,
      annotations: [],
      translations: {},
      capture: { source, title: source.url, author: "", language: "", segments: [] },
    };
    records.set(source.id, result);
    return result;
  }

  const digestEntries = payload.kind === "notidian-highlights" ? object(payload.digests) : payload;
  for (const [key, value] of Object.entries(digestEntries)) {
    if (!key.startsWith("digest_")) continue;
    const source = legacySource(key.slice("digest_".length));
    if (!source) continue;
    const item = object(value);
    const record = ensure(source);
    record.capture.title = text(item.videoTitle) || record.capture.title;
    record.capture.author = text(item.channelName) || record.capture.author;
    record.capture.language = text(item.transcriptLanguage) || record.capture.language;
    if (typeof item.timestamp === "number" && Number.isFinite(item.timestamp)) {
      record.updatedAt = Math.max(record.updatedAt, item.timestamp);
    }
    record.capture.segments = Array.isArray(item.transcript)
      ? item.transcript.flatMap((part, index): Segment[] => {
          const line = object(part);
          const start = milliseconds(line.start);
          const duration = milliseconds(line.duration);
          return typeof line.text === "string"
            ? [{
                id: start === undefined ? "p:" + index : segmentId(start, index),
                text: line.text,
                startMs: start,
                endMs: start !== undefined && duration !== undefined ? start + duration : undefined,
              }]
            : [];
        })
      : record.capture.segments;

    const overview = legacyOverview(item.analysis);
    if (overview) record.overview = overview;

    // Migrate legacy translation caches (paragraphCache keyed by segment text or id)
    const paraCache = object(item.paragraphCache);
    if (Object.keys(paraCache).length && record.capture.segments.length) {
      const targetLang = /^(ai-)?zh\b/iu.test(record.capture.language) ? "en" : "zh";
      const map: Record<string, string> = { ...(record.translations[targetLang] ?? {}) };
      for (const seg of record.capture.segments) {
        const byId = paraCache[seg.id];
        const byText = paraCache[seg.text];
        if (typeof byId === "string" && byId.trim()) map[seg.id] = byId.trim();
        else if (typeof byText === "string" && byText.trim()) map[seg.id] = byText.trim();
      }
      if (Object.keys(map).length) record.translations[targetLang] = map;
    }
  }

  // Migrate legacy property overrides (`ntd_property_overrides` / `propertyOverrides`)
  const propOverrides = object(payload.propertyOverrides ?? payload.ntd_property_overrides);
  for (const [key, value] of Object.entries(propOverrides)) {
    const source = legacySource(key);
    if (!source) continue;
    const props = object(value);
    const record = ensure(source);
    const tags = Array.isArray(props.tags)
      ? props.tags.filter((t): t is string => typeof t === "string" && t.trim().length > 0)
      : typeof props.tags === "string"
        ? props.tags.split(/[,，]/u).map((t) => t.trim()).filter(Boolean)
        : undefined;
    record.properties = {
      ...record.properties,
      ...(text(props.title) && { title: text(props.title) }),
      ...(text(props.author) && { author: text(props.author) }),
      ...(text(props.description) && { description: text(props.description) }),
      ...(text(props.published) && { published: text(props.published) }),
      ...(text(props.created) && { created: text(props.created) }),
      ...(tags?.length && { tags }),
    };
  }

  function register(
    record: CaptureRecord,
    kind: Annotation["kind"],
    content: string,
    index: number,
    startMs?: number,
    raw?: ObjectMap,
  ) {
    let segment: Segment | undefined;
    if (startMs !== undefined) {
      segment = record.capture.segments.findLast((line) => (line.startMs ?? Infinity) <= startMs);
    } else if (content) {
      segment = record.capture.segments.find((line) => line.text.includes(content));
    }
    const id = "legacy:" + kind + ":" + (text(raw?.id) || String(index));
    if (record.annotations.some((existing) => existing.id === id)) return;
    record.annotations.push({
      kind,
      id,
      text: content || segment?.text || "原有划线",
      quote: text(raw?.quote) || undefined,
      startMs,
      segmentId: segment?.id,
      color: text(raw?.color) || undefined,
      createdAt: typeof raw?.createdAt === "number" ? raw.createdAt : 0,
    });
  }

  const rawNotes = payload.notes ?? payload.ntd_notes ?? payload.ytd_notes;
  if (Array.isArray(rawNotes)) {
    rawNotes.forEach((value, index) => {
      const note = object(value);
      const source = parseSource(text(note.timestampedUrl)) ?? legacySource(text(note.videoId));
      if (!source || typeof note.text !== "string") return;
      const record = ensure(source);
      record.capture.title = text(note.videoTitle) || record.capture.title;
      record.capture.author = text(note.channelName) || record.capture.author;
      register(record, "note", note.text, index, milliseconds(note.timestampSeconds), note);
    });
  }

  for (const [kind, raw] of [
    ["annotation", payload.annotations ?? payload.ntd_annotations],
    ["highlight", payload.readerHighlights ?? payload.ntd_reader_highlights],
  ] as const) {
    for (const [key, entries] of Object.entries(object(raw))) {
      const source = legacySource(key);
      if (!source || !Array.isArray(entries)) continue;
      entries.forEach((entry, index) => {
        const metadata = object(entry);
        const position = milliseconds(typeof entry === "number" ? entry : metadata.seconds ?? metadata.start);
        if (kind === "annotation" && typeof metadata.text !== "string") return;
        const phrase = text(metadata.text || metadata.phrase || metadata.quote);
        register(ensure(source), kind, phrase, index, position, metadata);
      });
    }
  }

  return [...records.values()];
}
