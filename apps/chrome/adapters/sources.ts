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
import {
  isAllowedYouTubeLangCode,
  isChineseLangCode,
  pickBestLangFromList,
  pickBestTrackLang,
  resolveYouTubeTargetLanguage,
  validateYouTubeTranscript,
} from "./youtube-lang";
import type { AllowedYouTubeLang, YouTubePlayerSnapshot, YouTubeTrackMeta } from "./youtube-lang";

export interface PageInfo {
  title?: string;
  author?: string;
  tabId?: number;
  refresh?: boolean;
}

export interface VideoCaptureOptions {
  translateToEnglish?: (title: string, rows: Segment[]) => Promise<Segment[]>;
}

export type CaptureResult = { capture: Capture } | { pending: true };

const requestLimit = () => AbortSignal.timeout(22_000);
const clean = (text: string) => text.replace(/\s+/gu, " ").trim();
const NO_ALLOWED_YT_CAPTIONS_ERROR = "该视频暂无英文或中文字幕，请在设置中配置 AI 模型以自动转为英文字幕";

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
        type Track = {
          languageCode?: string;
          kind?: string;
          vssId?: string;
          baseUrl?: string;
          isTranslatable?: boolean;
        };
        type AdaptiveFormat = {
          audioTrack?: { id?: string; displayName?: string; audioIsDefault?: boolean };
        };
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
          streamingData?: {
            adaptiveFormats?: AdaptiveFormat[];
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
        const rawTracks = live?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
        const tracks = rawTracks
          .filter((track): track is Track & { languageCode: string } => typeof track?.languageCode === "string" && track.languageCode.trim().length > 0)
          .map((track) => ({
            languageCode: track.languageCode.trim(),
            ...(track.kind && { kind: track.kind }),
            ...(track.vssId && { vssId: track.vssId }),
            ...(track.baseUrl && { baseUrl: track.baseUrl }),
            ...(typeof track.isTranslatable === "boolean" && { isTranslatable: track.isTranslatable }),
          }));
        const asrTrack = tracks.find((track) => track.kind === "asr" || track.vssId?.startsWith("a."));
        const formats = live?.streamingData?.adaptiveFormats ?? [];
        const defaultAudio =
          formats.find((fmt) => fmt.audioTrack?.audioIsDefault && typeof fmt.audioTrack.id === "string") ??
          formats.find((fmt) => typeof fmt.audioTrack?.id === "string");
        const audioLangRaw = defaultAudio?.audioTrack?.id?.split(".")[0]?.trim() ?? "";
        const lengthSec = Number(live.videoDetails.lengthSeconds);
        const publishedRaw =
          live.microformat?.playerMicroformatRenderer?.publishDate ||
          live.microformat?.playerMicroformatRenderer?.uploadDate ||
          "";
        return {
          langs: tracks.map((track) => track.languageCode),
          tracks,
          asrLang: asrTrack?.languageCode ?? "",
          audioLang: audioLangRaw,
          original: asrTrack?.languageCode || audioLangRaw || "",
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

async function fetchYouTubeOembed(source: Source): Promise<{ title?: string; author?: string } | null> {
  try {
    const endpoint = new URL("https://www.youtube.com/oembed");
    endpoint.searchParams.set("url", source.url);
    endpoint.searchParams.set("format", "json");
    const response = await fetch(endpoint, { signal: requestLimit() });
    if (!response.ok) return null;
    const data = (await response.json()) as { title?: string; author_name?: string };
    return {
      title: data.title || undefined,
      author: data.author_name || undefined,
    };
  } catch {
    return null;
  }
}

async function youtubeMetadata(
  source: Source,
  page: PageInfo,
  snapshot: YouTubePlayerSnapshot | null,
  preloadedOembed?: { title?: string; author?: string } | null,
) {
  let title = snapshot?.title || page.title || preloadedOembed?.title || "";
  let author = snapshot?.author || page.author || preloadedOembed?.author || "";
  if (!title || !author) {
    const data = preloadedOembed === undefined ? await fetchYouTubeOembed(source) : preloadedOembed;
    if (data) {
      title = title || data.title || "";
      author = author || data.author || "";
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

function parseYouTubeJson3Events(payload: unknown): RawCaptionEntry[] {
  const events = asRecord(payload).events;
  if (!Array.isArray(events)) return [];
  const entries: RawCaptionEntry[] = [];
  for (const raw of events) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as { tStartMs?: unknown; dDurationMs?: unknown; segs?: unknown };
    const startMs = Number(item.tStartMs);
    if (!Number.isFinite(startMs) || !Array.isArray(item.segs)) continue;
    const text = clean(
      item.segs
        .map((seg) => (seg && typeof seg === "object" && typeof (seg as { utf8?: unknown }).utf8 === "string" ? (seg as { utf8: string }).utf8 : ""))
        .join(""),
    );
    if (!text) continue;
    const durationMs = Number(item.dDurationMs);
    entries.push({ text, startMs, durationMs: Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0 });
  }
  return entries;
}

async function fetchYouTubeAutoTranslatedEn(
  videoId: string,
  tracks: readonly YouTubeTrackMeta[] | undefined,
  preferredTabId?: number,
): Promise<RawCaptionEntry[] | null> {
  const candidate = tracks?.find((track) => track.baseUrl && track.isTranslatable !== false);
  if (!candidate?.baseUrl) return null;
  let timedTextUrl: URL;
  try {
    timedTextUrl = new URL(candidate.baseUrl);
  } catch {
    return null;
  }
  if (
    timedTextUrl.protocol !== "https:" ||
    (timedTextUrl.hostname !== "www.youtube.com" && timedTextUrl.hostname !== "youtube.com") ||
    !timedTextUrl.pathname.startsWith("/api/timedtext")
  ) {
    return null;
  }
  timedTextUrl.searchParams.set("fmt", "json3");
  timedTextUrl.searchParams.set("tlang", "en");
  const targetHref = timedTextUrl.href;

  let jsonPayload: unknown = null;
  const tabId = await findYouTubeTabId(videoId, preferredTabId);
  if (tabId !== undefined) {
    try {
      const [injection] = await chrome.scripting.executeScript({
        target: { tabId },
        world: "MAIN",
        args: [targetHref],
        func: async (href: string) => {
          try {
            const res = await fetch(href, { credentials: "include" });
            if (!res.ok) return null;
            return await res.json();
          } catch {
            return null;
          }
        },
      });
      jsonPayload = injection?.result ?? null;
    } catch {
      jsonPayload = null;
    }
  }

  if (!jsonPayload) {
    try {
      const res = await fetch(targetHref, { signal: requestLimit() });
      if (res.ok) jsonPayload = await res.json();
    } catch {
      jsonPayload = null;
    }
  }

  if (!jsonPayload) return null;
  const entries = parseYouTubeJson3Events(jsonPayload);
  return validateYouTubeTranscript("en", entries, "en").ok ? entries : null;
}

function extractSupadataEntries(result: Record<string, unknown>): RawCaptionEntry[] {
  return Array.isArray(result.content)
    ? result.content.flatMap((value): RawCaptionEntry[] => {
        if (!value || typeof value.text !== "string") return [];
        const offset = Number(value.offset);
        if (!Number.isFinite(offset)) return [];
        return [{ text: value.text, startMs: offset, durationMs: Number(value.duration) }];
      })
    : [];
}

function extractSupadataAvailableLangs(result: Record<string, unknown>): string[] {
  return Array.isArray(result.availableLangs)
    ? result.availableLangs.filter((lang): lang is string => typeof lang === "string" && lang.trim().length > 0)
    : [];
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
  options?: VideoCaptureOptions,
): Promise<CaptureResult> {
  if (!key.trim()) throw new Error("请先在设置中填写 Supadata API Key");
  const headers = { "x-api-key": key.trim() };

  if (page.refresh) {
    await deleteJob(source.id).catch(() => undefined);
  }
  let job = page.refresh ? undefined : await readJob(source.id);
  if (job?.language && !isAllowedYouTubeLangCode(job.language)) {
    await deleteJob(source.id).catch(() => undefined);
    job = undefined;
  }
  const hasJob = Boolean(job && Date.now() - job.updatedAt < 15 * 60_000);
  const snapshot = await readYouTubePlayerSnapshot(source, page.tabId);
  const oembedMeta = snapshot ? undefined : await fetchYouTubeOembed(source);
  const { target, narrationCertain } = resolveYouTubeTargetLanguage(snapshot, oembedMeta?.title || page.title);

  async function fetchTranscript(language?: string, allowSaveJob = true) {
    const endpoint = new URL("https://api.supadata.ai/v1/transcript");
    endpoint.searchParams.set("url", source.url);
    endpoint.searchParams.set("text", "false");
    endpoint.searchParams.set("mode", "native");
    if (language) endpoint.searchParams.set("lang", language);
    const response = await fetch(endpoint, { headers, signal: requestLimit() });
    if (response.status === 206 || response.status === 404) {
      return null;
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
      if (!allowSaveJob) return null;
      if (typeof body.jobId !== "string") throw new Error("Supadata 未返回字幕任务编号");
      await saveJob({
        id: source.id,
        providerId: body.jobId,
        updatedAt: Date.now(),
        language: language && isAllowedYouTubeLangCode(language) ? language : target,
        original: target,
      });
      return { __pending: true } as Record<string, unknown>;
    }
    return body;
  }

  const triedLangs = new Set<string>();
  const discoveredLangs = new Set<string>(snapshot?.langs ?? []);
  const state: {
    accepted: { entries: RawCaptionEntry[]; lang: AllowedYouTubeLang } | null;
    foreignFallback: { entries: RawCaptionEntry[]; lang: string } | null;
  } = {
    accepted: null,
    foreignFallback: null,
  };

  const inspectResult = (
    body: Record<string, unknown> | null,
    expectedTarget: AllowedYouTubeLang,
  ): { entries: RawCaptionEntry[]; lang: AllowedYouTubeLang } | null => {
    if (!body || body.__pending === true) return null;
    for (const langCode of extractSupadataAvailableLangs(body)) {
      discoveredLangs.add(langCode);
    }
    const entries = extractSupadataEntries(body);
    const resLang = typeof body.lang === "string" ? body.lang : "";
    const check = validateYouTubeTranscript(resLang, entries, expectedTarget);
    if (check.ok) return { entries, lang: check.lang };
    if (entries.length > 0 && !state.foreignFallback) {
      state.foreignFallback = { entries, lang: resLang };
    }
    return null;
  };

  const tryLang = async (
    langCode: string | undefined,
    expectedTarget: AllowedYouTubeLang,
    allowSaveJob = true,
  ): Promise<"pending" | "accepted" | "miss"> => {
    const keyName = (langCode ?? "").trim().toLowerCase();
    if (triedLangs.has(keyName)) return "miss";
    triedLangs.add(keyName);
    const body = await fetchTranscript(langCode, allowSaveJob);
    if (body?.__pending === true) return "pending";
    const hit = inspectResult(body, expectedTarget);
    if (hit) {
      state.accepted = hit;
      return "accepted";
    }
    return "miss";
  };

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
    const result = asRecord(await response.json());
    if (result.status === "failed") {
      await deleteJob(source.id);
      throw new Error("字幕任务失败");
    }
    if (result.status !== "completed") return { pending: true };
    await deleteJob(source.id);
    if (job.language) triedLangs.add(job.language.trim().toLowerCase());
    state.accepted = inspectResult(result, target);
  }

  // 1. Try best exact language for the video's narration target ("zh" for Chinese narration, "en" otherwise)
  if (!state.accepted) {
    const exactSnapshotLang = pickBestTrackLang(snapshot?.tracks, target);
    const firstCandidates =
      target === "zh"
        ? [exactSnapshotLang, "zh-Hans", "zh-CN", "zh", "zh-Hant", "zh-TW"].filter((v): v is string => Boolean(v))
        : [exactSnapshotLang, "en"].filter((v): v is string => Boolean(v));

    for (const candidate of firstCandidates) {
      const outcome = await tryLang(candidate, target, true);
      if (outcome === "pending") return { pending: true };
      if (outcome === "accepted") break;
      // If Supadata returned availableLangs, immediately jump to the exact matching code instead of guessing
      const discoveredExact = pickBestLangFromList([...discoveredLangs], target);
      if (discoveredExact && !triedLangs.has(discoveredExact.trim().toLowerCase())) {
        const discoveredOutcome = await tryLang(discoveredExact, target, true);
        if (discoveredOutcome === "pending") return { pending: true };
        if (discoveredOutcome === "accepted") break;
      }
      // If Supadata returned a response (meaning it told us availableLangs) and none match target, stop guessing variants
      if (discoveredLangs.size > 0 && !pickBestLangFromList([...discoveredLangs], target)) {
        break;
      }
    }
  }

  // 2. Cross-check the other allowed language ONLY when appropriate:
  //    - If target was "zh" but no Chinese track exists, fall back to English (never a 3rd language)
  //    - If target was "en" with uncertain narration (no open tab) and no English track exists, check Chinese
  if (!state.accepted) {
    if (target === "zh") {
      const enCode = pickBestLangFromList([...discoveredLangs], "en") ?? "en";
      const outcome = await tryLang(enCode, "en", true);
      if (outcome === "pending") return { pending: true };
    } else if (!narrationCertain && !pickBestLangFromList([...discoveredLangs], "en")) {
      const zhCode = pickBestLangFromList([...discoveredLangs], "zh");
      if (zhCode) {
        const outcome = await tryLang(zhCode, "zh", true);
        if (outcome === "pending") return { pending: true };
      } else if (discoveredLangs.size === 0) {
        for (const fallbackZh of ["zh-Hans", "zh-CN", "zh", "zh-Hant"]) {
          const outcome = await tryLang(fallbackZh, "zh", false);
          if (outcome === "accepted") break;
          if (discoveredLangs.size > 0) break;
        }
      }
    }
  }

  // 3. Fallback A: Official YouTube auto-translated English captions (tlang=en) when video only has foreign captions
  if (!state.accepted) {
    const ytTranslatedEn = await fetchYouTubeAutoTranslatedEn(source.videoId, snapshot?.tracks, page.tabId);
    if (ytTranslatedEn?.length) {
      state.accepted = { entries: ytTranslatedEn, lang: "en" };
    }
  }

  const meta = await youtubeMetadata(source, page, snapshot, oembedMeta);
  let finalSegments: Segment[] = [];
  let finalLang: AllowedYouTubeLang = "en";

  if (state.accepted) {
    finalLang = state.accepted.lang;
    finalSegments = buildYouTubeSegments(state.accepted.entries, finalLang);
  } else {
    // 4. Fallback B: Fetch raw foreign transcript purely in memory and translate to English via AI (NEVER display foreign text)
    if (!state.foreignFallback) {
      const rawBody = await fetchTranscript(undefined, false).catch(() => null);
      if (rawBody && rawBody.__pending !== true) {
        // Re-check in case default track was actually valid English/Chinese or revealed an available en/zh track
        const directTarget = inspectResult(rawBody, target);
        if (directTarget) {
          state.accepted = directTarget;
        } else {
          const discoveredEn = pickBestLangFromList([...discoveredLangs], "en");
          if (discoveredEn && !triedLangs.has(discoveredEn.trim().toLowerCase())) {
            await tryLang(discoveredEn, "en", false);
          } else if (!narrationCertain) {
            const discoveredZh = pickBestLangFromList([...discoveredLangs], "zh");
            if (discoveredZh && !triedLangs.has(discoveredZh.trim().toLowerCase())) {
              await tryLang(discoveredZh, "zh", false);
            }
          }
        }
      }
    }

    if (state.accepted) {
      finalLang = state.accepted.lang;
      finalSegments = buildYouTubeSegments(state.accepted.entries, finalLang);
    } else if (state.foreignFallback && options?.translateToEnglish) {
      const rawSegments = buildYouTubeSegments(state.foreignFallback.entries, state.foreignFallback.lang);
      if (rawSegments.length) {
        const translated = await options.translateToEnglish(meta.title, rawSegments).catch(() => []);
        if (translated.length && validateYouTubeTranscript("en", translated, "en").ok) {
          finalLang = "en";
          finalSegments = translated;
        }
      }
    }
  }

  // Final hard guard: strictly forbid any non-English, non-Chinese YouTube captions from ever being returned
  if (!finalSegments.length || !validateYouTubeTranscript(finalLang, finalSegments, finalLang).ok) {
    throw new Error(state.foreignFallback ? NO_ALLOWED_YT_CAPTIONS_ERROR : "没有可用的原生字幕");
  }

  const lastEnd = finalSegments.at(-1)?.endMs ?? finalSegments.at(-1)?.startMs;
  return {
    capture: {
      source,
      ...meta,
      durationMs: meta.durationMs ?? lastEnd,
      segments: finalSegments,
      language: isChineseLangCode(finalLang) ? "zh" : "en",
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

export function fetchVideoCapture(
  source: Exclude<Source, { kind: "wechat" }>,
  key: string,
  page: PageInfo,
  options?: VideoCaptureOptions,
) {
  return source.kind === "youtube" ? youtube(source, key, page, options) : bilibili(source);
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
