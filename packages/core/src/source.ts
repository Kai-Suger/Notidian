export type Source =
  | { kind: "youtube"; id: string; url: string; videoId: string }
  | { kind: "bilibili"; id: string; url: string; videoId: string; page: number }
  | { kind: "wechat"; id: string; url: string };

export interface Segment {
  id: string;
  text: string;
  startMs?: number;
  endMs?: number;
}

export interface Capture {
  source: Source;
  title: string;
  author: string;
  language: string;
  segments: Segment[];
  segmentVersion?: number;
  playerCid?: number;
  description?: string;
  durationMs?: number;
  publishedAt?: string;
  pageCount?: number;
}

export interface Annotation {
  id: string;
  kind: "note" | "highlight" | "annotation";
  text: string;
  quote?: string;
  imageDataUrl?: string;
  segmentId?: string;
  startMs?: number;
  offset?: number;
  createdAt: number;
  color?: string;
}

export interface Overview {
  summary: string;
  chapters: Array<{ title: string; text: string; startMs?: number }>;
  quotes: Array<{ text: string; startMs?: number }>;
  keyMoments?: number[];
}

const youtubeId = /^[\w-]{11}$/u;
const bilibiliId = /^BV[0-9A-Za-z]{10}$/u;

export function parseSource(input: string): Source | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;

  const [prefix = "", suffix = ""] = url.pathname.split("/").filter(Boolean);
  if (["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"].includes(url.hostname)) {
    const id = url.hostname === "youtu.be"
      ? prefix
      : prefix === "watch" ? url.searchParams.get("v")
        : ["embed", "shorts", "live"].includes(prefix) ? suffix : null;
    return id && youtubeId.test(id)
      ? { kind: "youtube", id: "youtube:" + id, url: "https://www.youtube.com/watch?v=" + id, videoId: id }
      : null;
  }

  if (["www.bilibili.com", "bilibili.com", "player.bilibili.com"].includes(url.hostname)) {
    const id = prefix === "video" ? suffix
      : ["list", "player.html"].includes(prefix) ? url.searchParams.get("bvid") : null;
    if (!id || !bilibiliId.test(id)) return null;
    const requestedPage = Number(url.searchParams.get("p") || url.searchParams.get("page") || "1");
    const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
    const canonical = new URL("/video/" + id, "https://www.bilibili.com");
    if (page > 1) canonical.searchParams.set("p", String(page));
    return { kind: "bilibili", id: "bilibili:" + id + ":p" + page, url: canonical.href, videoId: id, page };
  }

  if (url.hostname === "mp.weixin.qq.com" && prefix === "s") {
    if (/^\/s\/[\w-]+\/?$/u.test(url.pathname)) {
      return { kind: "wechat", id: "wechat:" + suffix, url: "https://mp.weixin.qq.com/s/" + suffix };
    }
    const keys = ["__biz", "mid", "idx", "sn"];
    const canonical = new URL("https://mp.weixin.qq.com/s");
    for (const key of keys) {
      const value = url.searchParams.get(key);
      if (value) canonical.searchParams.set(key, value);
    }
    if (keys.slice(0, 3).every((key) => canonical.searchParams.has(key))) {
      const identity = keys.slice(0, 3).map((key) => encodeURIComponent(canonical.searchParams.get(key)!)).join(":");
      return { kind: "wechat", id: "wechat:" + identity, url: canonical.href };
    }
  }
  return null;
}

export function formatTime(startMs: number): string {
  const seconds = Math.floor(Math.max(0, startMs) / 1000);
  const second = String(seconds % 60).padStart(2, "0");
  const minute = Math.floor(seconds / 60) % 60;
  return seconds >= 3600
    ? [Math.floor(seconds / 3600), String(minute).padStart(2, "0"), second].join(":")
    : minute + ":" + second;
}

export function sourceLink(source: Source, startMs?: number): string {
  if (source.kind === "wechat" || startMs === undefined || !Number.isFinite(startMs)) return source.url;
  const seconds = Math.max(0, Math.floor(startMs / 1000));
  const url = new URL(source.url);
  url.searchParams.set("t", source.kind === "youtube" ? seconds + "s" : String(seconds));
  return url.href;
}

export function segmentId(startMs: number, index: number): string {
  return "t:" + startMs + ":" + index;
}

export function languageFor(text: string, fallback = "en"): string {
  if (/[\u3040-\u30ff]/u.test(text)) return "ja";
  if (/[\uac00-\ud7af]/u.test(text)) return "ko";
  return /[\u3400-\u9fff]/u.test(text) ? "zh" : fallback;
}

export function isAbsoluteVaultPath(value: string): boolean {
  const trimmed = value.trim();
  return /^(?:\/|~\/|[a-zA-Z]:[\\/]|\\\\)/u.test(trimmed);
}
