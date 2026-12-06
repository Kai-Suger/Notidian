import md5 from "md5";
import {
  BILIBILI_SEGMENT_VERSION,
  asRecord,
  formatDate,
  groupBilibiliEntries,
  groupTranscriptEntries,
  languageFor,
  parseSource,
} from "@notidian/core";
import type { Capture, RawCaptionEntry, Segment, Source } from "@notidian/core";
import { deleteJob, readJob, saveJob } from "./storage";

interface YouTubePlayerSnapshot {
  langs: string[];
  original: string;
  title?: string;
  author?: string;
  description?: string;
  durationMs?: number;
  publishedAt?: string;
}

export interface PageInfo {
  title?: string;
  author?: string;
  tabId?: number;
  refresh?: boolean;
}

export type CaptureResult = { capture: Capture } | { pending: true };

const requestLimit = () => AbortSignal.timeout(22_000);
const clean = (text: string) => text.replace(/\s+/gu, " ").trim();
const primary = (lang: string) => lang.toLowerCase().replace(/^ai-/u, "").split(/[-_]/u)[0] ?? "";

async function findYouTubeTabId(videoId: string, preferredTabId?: number): Promise<number | undefined> {
  if (preferredTabId !== undefined) return preferredTabId;
  try {
    const tabs = await chrome.tabs.query({
      url: ["https://www.youtube.com/*", "https://youtube.com/*", "https://m.youtube.com/*", "https://music.youtube.com/*"],
    });
    const match = tabs.find((tab) => {
      if (tab.id === undefined || !tab.url) return false;
      const parsed = parseSource(tab.url);
      return parsed?.kind === "youtube" && parsed.videoId === videoId;
    });
    return match?.id;
  } catch {
    return undefined;
  }
}

/**
 * Synchronous, zero-network snapshot of the open YouTube tab's player metadata & available caption languages (<10ms).
 */
async function readYouTubePlayerSnapshot(
  source: Extract<Source, { kind: "youtube" }>,
  preferredTabId?: number,
): Promise<YouTubePlayerSnapshot | null> {
  const tabId = await findYouTubeTabId(source.videoId, preferredTabId);
  if (tabId === undefined) return null;
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      args: [source.videoId],
      func: (videoId) => {
        type Track = { languageCode?: string; kind?: string; vssId?: string };
        type Player = {
          videoDetails?: {
            videoId?: string;
            title?: string;
            author?: string;
            shortDescription?: string;
            lengthSeconds?: string;
          };
          microformat?: {
            playerMicroformatRenderer?: {
              publishDate?: string;
              uploadDate?: string;
            };
          };
          captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: Track[] } };
        };
        const node = document.getElementById("movie_player") as (HTMLElement & { getPlayerResponse?: () => Player }) | null;
        let live: Player | undefined;
        try {
          live = node?.getPlayerResponse?.();
        } catch {
          live = undefined;
        }
        if (!live?.videoDetails?.videoId || live.videoDetails.videoId !== videoId) {
          live = (window as Window & { ytInitialPlayerResponse?: Player }).ytInitialPlayerResponse;
        }
        if (live?.videoDetails?.videoId !== videoId) return null;
        const tracks = live?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
        const spoken = tracks.find((track) => track.kind === "asr" || track.vssId?.startsWith("a.")) ?? tracks[0];
        const lengthSec = Number(live.videoDetails.lengthSeconds);
        const publishedRaw =
          live.microformat?.playerMicroformatRenderer?.publishDate ||
          live.microformat?.playerMicroformatRenderer?.uploadDate ||
          "";
        return {
          langs: tracks.map((track) => track.languageCode ?? "").filter(Boolean),
          original: spoken?.languageCode ?? "",
          title: live.videoDetails.title || undefined,
          author: live.videoDetails.author || undefined,
          description: live.videoDetails.shortDescription || undefined,
          durationMs: Number.isFinite(lengthSec) && lengthSec > 0 ? Math.round(lengthSec * 1_000) : undefined,
          publishedAt: publishedRaw ? publishedRaw.slice(0, 10) : undefined,
        };
      },
    });
    return injection?.result ?? null;
  } catch {
    return null;
  }
}

function buildYouTubeSegments(rawEntries: RawCaptionEntry[], langHint?: string): Segment[] {
  const isCjkLang = Boolean(langHint && /^(ai-)?(zh|ja|ko)\b/iu.test(langHint));
  return isCjkLang ? groupBilibiliEntries(rawEntries) : groupTranscriptEntries(rawEntries);
}

async function youtubeMetadata(source: Source, page: PageInfo, snapshot: YouTubePlayerSnapshot | null) {
  let title = snapshot?.title || page.title || "";
  let author = snapshot?.author || page.author || "";
  if (!title || !author) {
    try {
      const endpoint = new URL("https://www.youtube.com/oembed");
      endpoint.searchParams.set("url", source.url);
      endpoint.searchParams.set("format", "json");
      const response = await fetch(endpoint, { signal: requestLimit() });
      if (response.ok) {
        const data = (await response.json()) as { title?: string; author_name?: string };
        title = title || data.title || "";
        author = author || data.author_name || "";
      }
    } catch {
      /* Captions can still be read when video metadata is unavailable. */
    }
  }
  return {
    title: title || "YouTube 视频",
    author,
    ...(snapshot?.description && { description: snapshot.description }),
    ...(snapshot?.durationMs && { durationMs: snapshot.durationMs }),
    ...(snapshot?.publishedAt && { publishedAt: snapshot.publishedAt }),
  };
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { message?: string; error?: string | { message?: string } };
    if (typeof data.message === "string" && data.message.trim()) return data.message.trim();
    if (typeof data.error === "string" && data.error.trim()) return data.error.trim();
    if (data.error && typeof data.error === "object" && typeof data.error.message === "string") {
      return data.error.message.trim();
    }
  } catch {
    /* ignore */
  }
  return "";
}

async function youtube(
  source: Extract<Source, { kind: "youtube" }>,
  key: string,
  page: PageInfo,
): Promise<CaptureResult> {
  if (!key.trim()) throw new Error("请先在设置中填写 Supadata API Key");
  const headers = { "x-api-key": key.trim() };

  if (page.refresh) {
    await deleteJob(source.id).catch(() => undefined);
  }
  const job = page.refresh ? undefined : await readJob(source.id);
  const hasJob = Boolean(job && Date.now() - job.updatedAt < 15 * 60_000);
  const snapshot = hasJob ? null : await readYouTubePlayerSnapshot(source, page.tabId);
  const hasHint = Boolean(snapshot && snapshot.langs.length > 0);
  const original = hasJob ? (job?.original ?? "") : hasHint ? snapshot!.original : "";
  const preferred = hasJob
    ? (job?.language ?? "")
    : hasHint
      ? original || (snapshot!.langs.find((lang) => primary(lang) === "en") ?? snapshot!.langs[0] ?? "")
      : "";

  async function fetchTranscript(language?: string) {
    const endpoint = new URL("https://api.supadata.ai/v1/transcript");
    endpoint.searchParams.set("url", source.url);
    endpoint.searchParams.set("text", "false");
    endpoint.searchParams.set("mode", "native");
    if (language) endpoint.searchParams.set("lang", language);
    const response = await fetch(endpoint, { headers, signal: requestLimit() });
    if (response.status === 206 || response.status === 404) {
      if (language) return null;
      throw new Error("没有可用的原生字幕");
    }
    if (response.status === 401 || response.status === 403) {
      const detail = await readErrorMessage(response);
      throw new Error("Supadata API Key 无效或无权限" + (detail ? "：" + detail : ""));
    }
    if (response.status === 429) {
      const detail = await readErrorMessage(response);
      throw new Error("Supadata 额度已达上限或触发限流" + (detail ? "：" + detail : ""));
    }
    if (!response.ok) {
      const detail = await readErrorMessage(response);
      throw new Error("Supadata 请求失败（HTTP " + response.status + "）" + (detail ? "：" + detail : ""));
    }
    const body = asRecord(await response.json());
    if (response.status === 202) {
      if (typeof body.jobId !== "string") throw new Error("Supadata 未返回字幕任务编号");
      await saveJob({ id: source.id, providerId: body.jobId, updatedAt: Date.now(), language, original: primary(original) });
      return { __pending: true } as Record<string, unknown>;
    }
    return body;
  }

  let result: Record<string, unknown> | null;
  if (hasJob && job) {
    const response = await fetch(
      "https://api.supadata.ai/v1/transcript/" + encodeURIComponent(job.providerId),
      { headers, signal: requestLimit() },
    );
    if (!response.ok) {
      if ([400, 404, 410, 500].includes(response.status)) {
        await deleteJob(source.id).catch(() => undefined);
      }
      const detail = await readErrorMessage(response);
      throw new Error("字幕任务查询失败（HTTP " + response.status + "）" + (detail ? "：" + detail : ""));
    }
    result = asRecord(await response.json());
    if (result.status === "failed") {
      await deleteJob(source.id);
      throw new Error("字幕任务失败");
    }
    if (result.status !== "completed") return { pending: true };
    await deleteJob(source.id);
  } else {
    result = await fetchTranscript(preferred || undefined);
    // If the exact language code (e.g. zh-Hant / zh-TW) wasn't matched by Supadata, retry without lang filter
    if (result === null && preferred) {
      result = await fetchTranscript(undefined);
    }
  }
  if (!result || result.__pending === true) return { pending: true };

  const actual = () => primary(typeof result?.lang === "string" ? result.lang : "");
  const findExactLang = (targetPrimary: string) =>
    Array.isArray(result?.availableLangs)
      ? result.availableLangs.find((lang): lang is string => typeof lang === "string" && primary(lang) === targetPrimary)
      : undefined;

  const preferredPrimary = primary(preferred);
  if (preferredPrimary && actual() !== preferredPrimary) {
    const exactPreferred = findExactLang(preferredPrimary);
    if (!hasJob && exactPreferred && exactPreferred !== preferred) {
      const retry = await fetchTranscript(exactPreferred).catch(() => null);
      if (retry && retry.__pending !== true) result = retry;
    }
  }

  const rawEntries: RawCaptionEntry[] = Array.isArray(result.content)
    ? result.content.flatMap((value): RawCaptionEntry[] => {
        if (!value || typeof value.text !== "string") return [];
        const offset = Number(value.offset);
        if (!Number.isFinite(offset)) return [];
        return [{ text: value.text, startMs: offset, durationMs: Number(value.duration) }];
      })
    : [];

  const lang = typeof result.lang === "string" ? result.lang : languageFor(rawEntries[0]?.text ?? "");
  const segments = buildYouTubeSegments(rawEntries, lang);
  if (!segments.length) throw new Error("字幕内容为空");

  const finalSnapshot = snapshot ?? (await readYouTubePlayerSnapshot(source, page.tabId));
  const meta = await youtubeMetadata(source, page, finalSnapshot);
  const lastEnd = segments.at(-1)?.endMs ?? segments.at(-1)?.startMs;
  return {
    capture: {
      source,
      ...meta,
      durationMs: meta.durationMs ?? lastEnd,
      segments,
      language: lang,
    },
  };
}

const mixingOrder = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
  27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
];
let biliKey: { value: string; expires: number } | undefined;

function mapBiliError(code: unknown, fallback: string): string {
  switch (code) {
    case -404:
    case 62002:
    case 62004:
      return "B 站视频不可访问或已下架";
    case -403:
      return "访问受限，请确认已在浏览器登录 B 站";
    case -352:
      return "触发 B 站风控校验，请刷新 B 站页面或稍后再试";
    default:
      return fallback || "B 站请求失败";
  }
}

async function biliRequest(path: string, params?: string): Promise<Record<string, unknown>> {
  const url = "https://api.bilibili.com" + path + (params ? "?" + params : "");
  const response = await fetch(url, { credentials: "include", signal: requestLimit() });
  if (!response.ok) throw new Error("B 站请求失败（HTTP " + response.status + "）");
  const result = asRecord(await response.json());
  if (result.code !== 0) {
    throw new Error(mapBiliError(result.code, typeof result.message === "string" ? result.message : ""));
  }
  return asRecord(result.data);
}

async function wbiKey() {
  if (biliKey && biliKey.expires > Date.now()) return biliKey.value;
  const response = await fetch("https://api.bilibili.com/x/web-interface/nav", {
    credentials: "include",
    signal: requestLimit(),
  });
  if (!response.ok) throw new Error("无法获取 B 站字幕签名");
  const payload = asRecord(await response.json());
  const images = asRecord(asRecord(payload.data).wbi_img);
  const imageKey = (value: unknown) => {
    if (typeof value !== "string") return "";
    const noQuery = value.split("?")[0] ?? "";
    const file = noQuery.split("/").at(-1) ?? "";
    const dot = file.lastIndexOf(".");
    return dot > 0 ? file.slice(0, dot) : file;
  };
  const joined = imageKey(images.img_url) + imageKey(images.sub_url);
  if (joined.length < 64) throw new Error("B 站字幕签名数据不完整");
  const value = mixingOrder.map((index) => joined[index]).join("");
  biliKey = { value, expires: Date.now() + 3_600_000 };
  return value;
}

export function signedBiliParams(params: Record<string, string | number>, key: string, epoch: number) {
  const query = Object.entries({ ...params, wts: epoch })
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([name, value]) => encodeURIComponent(name) + "=" + encodeURIComponent(String(value).replace(/[!'()*]/gu, "")))
    .join("&");
  return query + "&w_rid=" + md5(query + key);
}

async function bilibili(source: Extract<Source, { kind: "bilibili" }>): Promise<CaptureResult> {
  const [video, key] = await Promise.all([
    biliRequest("/x/web-interface/view", "bvid=" + source.videoId),
    wbiKey(),
  ]);
  const pages = Array.isArray(video.pages) ? video.pages : [];
  const selected = pages.find((part) => part?.page === source.page);
  if (!selected && source.page > 1) throw new Error("没有找到这个分 P");
  const cid = Number(selected?.cid ?? video.cid);
  const aid = Number(video.aid);
  if (!Number.isSafeInteger(cid) || cid <= 0 || !Number.isSafeInteger(aid) || aid <= 0) {
    throw new Error("B 站视频信息不完整");
  }
  const player = await biliRequest(
    "/x/player/wbi/v2",
    signedBiliParams({ aid, cid, bvid: source.videoId }, key, Math.floor(Date.now() / 1000)),
  );
  const subtitle = player.subtitle && typeof player.subtitle === "object" ? asRecord(player.subtitle) : {};
  const tracks = Array.isArray(subtitle.subtitles)
    ? subtitle.subtitles.filter(
        (track): track is { subtitle_url: string; lan?: string; ai_type?: number; ai_status?: number } =>
          typeof track?.subtitle_url === "string" && track.subtitle_url.trim().length > 0,
      )
    : [];

  const rank = (track: { lan?: string; ai_type?: number; ai_status?: number }) => {
    const rawLan = (track.lan ?? "").toLowerCase();
    const isAi = rawLan.startsWith("ai-") || Boolean(track.ai_type) || Boolean(track.ai_status);
    const cleaned = rawLan.replace(/^ai-/u, "");
    const langScore =
      cleaned === "zh-cn" || cleaned === "zh-hans"
        ? 0
        : cleaned.startsWith("zh")
          ? 2
          : cleaned.startsWith("en")
            ? 4
            : 6;
    return langScore + (isAi ? 1 : 0);
  };
  const track = tracks.sort((a, b) => rank(a) - rank(b))[0];
  if (!track) {
    throw new Error(player.need_login_subtitle ? "请先在浏览器登录 B 站，再读取字幕" : "这个视频暂无字幕");
  }
  const url = new URL(track.subtitle_url.trim(), "https://api.bilibili.com");
  if (url.protocol === "http:") url.protocol = "https:";
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    !(url.hostname === "api.bilibili.com" || url.hostname.endsWith(".hdslb.com"))
  ) {
    throw new Error("字幕下载地址不可用");
  }
  const response = await fetch(url, { credentials: "omit", signal: requestLimit() });
  if (!response.ok) throw new Error("B 站字幕下载失败（HTTP " + response.status + "）");
  const result = asRecord(await response.json());
  const rawEntries: RawCaptionEntry[] = Array.isArray(result.body)
    ? result.body.flatMap((value): RawCaptionEntry[] => {
        if (!value || typeof value.content !== "string") return [];
        const from = Number(value.from);
        const to = Number(value.to);
        if (!Number.isFinite(from)) return [];
        return [{ text: value.content, startMs: from * 1000, durationMs: Number.isFinite(to) ? Math.max(0, (to - from) * 1000) : 0 }];
      })
    : [];
  const segments = groupBilibiliEntries(rawEntries);
  if (!segments.length) throw new Error("字幕内容为空");

  const owner = video.owner && typeof video.owner === "object" ? asRecord(video.owner) : {};
  const durationSec = Number(selected?.duration ?? video.duration);
  const pubdate = Number(video.pubdate);
  return {
    capture: {
      source,
      segments,
      segmentVersion: BILIBILI_SEGMENT_VERSION,
      playerCid: cid,
      title: (pages.length > 1 ? String(selected?.part ?? "") : "") || String(video.title ?? "B 站视频"),
      author: typeof owner.name === "string" ? owner.name : "",
      language: typeof track.lan === "string" ? track.lan : languageFor(segments[0]?.text ?? ""),
      ...(typeof video.desc === "string" && video.desc.trim() && { description: video.desc.trim() }),
      ...(Number.isFinite(durationSec) && durationSec > 0 && { durationMs: Math.round(durationSec * 1_000) }),
      ...(Number.isFinite(pubdate) && pubdate > 0 && { publishedAt: formatDate(pubdate * 1_000, "YYYY-MM-DD") }),
      ...(pages.length > 1 && { pageCount: pages.length }),
    },
  };
}

export function fetchVideoCapture(source: Exclude<Source, { kind: "wechat" }>, key: string, page: PageInfo) {
  return source.kind === "youtube" ? youtube(source, key, page) : bilibili(source);
}

function decodeHtmlEntities(input: string): string {
  const textarea = document.createElement("textarea");
  textarea.innerHTML = input;
  return textarea.value;
}

function extractWechatScriptMeta(html: string): { title?: string; author?: string; publishedAt?: string } {
  const titleMatch = /var\s+msg_title\s*=\s*['"]([^'"]+)['"]/u.exec(html);
  const authorMatch = /var\s+nickname\s*=\s*['"]([^'"]+)['"]/u.exec(html);
  const timeMatch = /(?:var\s+oriCreateTime|create_time)\s*[:=]\s*['"]?(\d{9,11})['"]?/u.exec(html);
  const ts = timeMatch ? Number(timeMatch[1]) : NaN;
  return {
    title: titleMatch?.[1] ? clean(decodeHtmlEntities(titleMatch[1])) : undefined,
    author: authorMatch?.[1] ? clean(decodeHtmlEntities(authorMatch[1])) : undefined,
    publishedAt: Number.isFinite(ts) && ts > 0 ? formatDate(ts * 1_000, "YYYY-MM-DD") : undefined,
  };
}

const WECHAT_BLOCK_SELECTOR = "p, section, blockquote, li, table, h1, h2, h3, h4, h5, h6, pre, div";

export async function fetchArticle(source: Extract<Source, { kind: "wechat" }>): Promise<Capture> {
  const response = await fetch(source.url, { credentials: "omit", signal: requestLimit() });
  if (!response.ok) throw new Error("公众号文章请求失败（HTTP " + response.status + "）");
  const html = await response.text();
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const content = parsed.querySelector("#js_content");
  if (!content) throw new Error("页面没有可读取的公众号正文");
  content.querySelectorAll("script, style, iframe, svg, video, audio, button").forEach((element) => element.remove());

  const texts: string[] = [];
  const walk = (node: Element) => {
    const childBlocks = Array.from(node.children).filter((child) => child.matches(WECHAT_BLOCK_SELECTOR) || child.querySelector(WECHAT_BLOCK_SELECTOR));
    if (!childBlocks.length) {
      const value = clean(node.textContent ?? "");
      if (value) texts.push(value);
      return;
    }
    let directBuffer = "";
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        directBuffer += " " + (child.textContent ?? "");
      } else if (child instanceof Element) {
        if (child.matches(WECHAT_BLOCK_SELECTOR) || child.querySelector(WECHAT_BLOCK_SELECTOR)) {
          const flushed = clean(directBuffer);
          if (flushed) texts.push(flushed);
          directBuffer = "";
          walk(child);
        } else {
          directBuffer += " " + (child.textContent ?? "");
        }
      }
    }
    const trailing = clean(directBuffer);
    if (trailing) texts.push(trailing);
  };

  walk(content);
  const segments: Segment[] = texts.map((text, index) => ({ id: "p:" + index, text }));
  if (!segments.length) throw new Error("公众号正文为空");

  const fallbackMeta = extractWechatScriptMeta(html);
  const domTitle = clean(parsed.querySelector("#activity-name")?.textContent ?? "");
  const domAuthor = clean(parsed.querySelector("#js_name")?.textContent ?? "");
  return {
    source,
    segments,
    title: domTitle || fallbackMeta.title || clean(parsed.title) || "公众号文章",
    author: domAuthor || fallbackMeta.author || "",
    ...(fallbackMeta.publishedAt && { publishedAt: fallbackMeta.publishedAt }),
    language: languageFor(segments[0]?.text ?? "", "zh"),
  };
}
