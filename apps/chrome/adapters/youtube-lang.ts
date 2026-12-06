import type { Capture } from "@notidian/core";

export type AllowedYouTubeLang = "en" | "zh";

export interface YouTubeTrackMeta {
  languageCode: string;
  kind?: string;
  vssId?: string;
  baseUrl?: string;
  isTranslatable?: boolean;
}

export interface YouTubePlayerSnapshot {
  langs: string[];
  tracks?: YouTubeTrackMeta[];
  asrLang?: string;
  audioLang?: string;
  original: string;
  title?: string;
  author?: string;
  description?: string;
  durationMs?: number;
  publishedAt?: string;
}

const CHINESE_PRIMARY_CODES = new Set(["zh", "yue", "cmn", "wuu", "nan", "hak"]);

const HAN_RE = /\p{Script=Han}/gu;
const LATIN_RE = /\p{Script=Latin}/gu;
const ARABIC_RE = /\p{Script=Arabic}/gu;
const FORBIDDEN_SCRIPT_RE =
  /[\p{Script=Arabic}\p{Script=Cyrillic}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Gujarati}\p{Script=Gurmukhi}\p{Script=Thai}\p{Script=Lao}\p{Script=Myanmar}\p{Script=Khmer}\p{Script=Hebrew}\p{Script=Greek}\p{Script=Armenian}\p{Script=Georgian}\p{Script=Ethiopic}\p{Script=Sinhala}\p{Script=Tibetan}]/gu;

export function normalizeYouTubePrimary(lang: string): string {
  const cleaned = lang
    .trim()
    .toLowerCase()
    .replace(/^(?:ai-|a\.)/u, "");
  const base = cleaned.split(/[-_.]/u)[0] ?? "";
  return CHINESE_PRIMARY_CODES.has(base) ? "zh" : base;
}

export function isChineseLangCode(lang: string): boolean {
  return normalizeYouTubePrimary(lang) === "zh";
}

export function isEnglishLangCode(lang: string): boolean {
  return normalizeYouTubePrimary(lang) === "en";
}

export function isAllowedYouTubeLangCode(lang: string): boolean {
  const primary = normalizeYouTubePrimary(lang);
  return primary === "en" || primary === "zh";
}

function countMatches(text: string, pattern: RegExp): number {
  const matches = text.match(pattern);
  return matches ? matches.length : 0;
}

export type ScriptClass = "en" | "zh" | "forbidden" | "unknown";

export function classifyTextScript(items: ReadonlyArray<{ text: string }> | string): ScriptClass {
  let sample = "";
  if (typeof items === "string") {
    sample = items.slice(0, 6_000);
  } else {
    if (!items.length) return "unknown";
    const maxSamples = 80;
    const step = items.length <= maxSamples ? 1 : items.length / maxSamples;
    const parts: string[] = [];
    let totalChars = 0;
    for (let i = 0; i < items.length && totalChars < 6_000; i += step) {
      const piece = items[Math.floor(i)]?.text ?? "";
      if (!piece.trim()) continue;
      parts.push(piece);
      totalChars += piece.length;
    }
    sample = parts.join(" ");
  }

  const han = countMatches(sample, HAN_RE);
  const latin = countMatches(sample, LATIN_RE);
  const arabic = countMatches(sample, ARABIC_RE);
  const forbidden = countMatches(sample, FORBIDDEN_SCRIPT_RE);
  const totalLetters = han + latin + forbidden;
  if (totalLetters === 0) return "unknown";

  if (arabic >= 3 && (arabic / totalLetters >= 0.02 || arabic >= 10)) {
    return "forbidden";
  }
  if (forbidden >= 3 && (forbidden / totalLetters >= 0.04 || forbidden >= 12)) {
    return "forbidden";
  }
  if (han >= 6 && han / Math.max(1, han + latin) >= 0.2) {
    return "zh";
  }
  if (latin >= 1) {
    return "en";
  }
  if (han >= 1) {
    return "zh";
  }
  return "unknown";
}

export function isLikelyChineseText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (countMatches(trimmed, FORBIDDEN_SCRIPT_RE) > 0) return false;
  const han = countMatches(trimmed, HAN_RE);
  const latin = countMatches(trimmed, LATIN_RE);
  return han >= 2 && han / Math.max(1, han + latin) >= 0.25;
}

export function resolveYouTubeTargetLanguage(
  snapshot: YouTubePlayerSnapshot | null,
  fallbackTitle?: string,
): { target: AllowedYouTubeLang; narrationCertain: boolean } {
  if (snapshot?.asrLang) {
    return {
      target: isChineseLangCode(snapshot.asrLang) ? "zh" : "en",
      narrationCertain: true,
    };
  }

  if (snapshot?.audioLang) {
    return {
      target: isChineseLangCode(snapshot.audioLang) ? "zh" : "en",
      narrationCertain: true,
    };
  }

  const langs = snapshot?.tracks?.length
    ? snapshot.tracks.map((track) => track.languageCode).filter(Boolean)
    : (snapshot?.langs ?? []);

  if (langs.length > 0) {
    const origTrack = langs.find((lang) => /-orig\b/iu.test(lang));
    if (origTrack) {
      return {
        target: isChineseLangCode(origTrack) ? "zh" : "en",
        narrationCertain: true,
      };
    }

    const hasZh = langs.some(isChineseLangCode);
    const hasEn = langs.some(isEnglishLangCode);
    if (hasZh && !hasEn) return { target: "zh", narrationCertain: true };
    if (hasEn && !hasZh) return { target: "en", narrationCertain: true };
    if (hasZh && hasEn) {
      const desc = snapshot?.description?.trim() ?? "";
      const title = snapshot?.title?.trim() || fallbackTitle?.trim() || "";
      if ((desc && isLikelyChineseText(desc)) || (!desc && isLikelyChineseText(title))) {
        return { target: "zh", narrationCertain: false };
      }
      return { target: "en", narrationCertain: false };
    }
    // Only non-EN/non-ZH tracks exist (e.g. Arabic, Spanish, Japanese) -> must appear in English
    return { target: "en", narrationCertain: true };
  }

  if (fallbackTitle && isLikelyChineseText(fallbackTitle)) {
    return { target: "zh", narrationCertain: false };
  }
  return { target: "en", narrationCertain: false };
}

function rankLangCode(lang: string, target: AllowedYouTubeLang, isAsr = false): number {
  const lower = lang.trim().toLowerCase().replace(/^(?:ai-|a\.)/u, "");
  let score = 50;
  if (target === "en") {
    if (lower === "en") score = 0;
    else if (lower === "en-us") score = 2;
    else if (lower === "en-gb") score = 4;
    else if (lower === "en-orig") score = 6;
    else if (lower.startsWith("en")) score = 10;
  } else {
    if (lower === "zh-hans" || lower === "zh-cn") score = 0;
    else if (lower === "zh") score = 2;
    else if (lower === "zh-hant" || lower === "zh-tw") score = 4;
    else if (lower === "zh-hk") score = 6;
    else if (isChineseLangCode(lower)) score = 10;
  }
  return score + (isAsr ? 1 : 0);
}

export function pickBestLangFromList(langs: readonly string[], target: AllowedYouTubeLang): string | undefined {
  const matching = langs.filter((lang) =>
    target === "zh" ? isChineseLangCode(lang) : isEnglishLangCode(lang),
  );
  if (!matching.length) return undefined;
  return [...matching].sort((a, b) => rankLangCode(a, target) - rankLangCode(b, target))[0];
}

export function pickBestTrackLang(
  tracks: readonly YouTubeTrackMeta[] | undefined,
  target: AllowedYouTubeLang,
): string | undefined {
  if (!tracks?.length) return undefined;
  const matching = tracks.filter((track) =>
    track.languageCode && (target === "zh" ? isChineseLangCode(track.languageCode) : isEnglishLangCode(track.languageCode)),
  );
  if (!matching.length) return undefined;
  return [...matching].sort((a, b) => {
    const aAsr = a.kind === "asr" || Boolean(a.vssId?.startsWith("a."));
    const bAsr = b.kind === "asr" || Boolean(b.vssId?.startsWith("a."));
    return rankLangCode(a.languageCode, target, aAsr) - rankLangCode(b.languageCode, target, bAsr);
  })[0]?.languageCode;
}

export function validateYouTubeTranscript(
  langCode: string | undefined,
  entries: ReadonlyArray<{ text: string }>,
  expectedTarget?: AllowedYouTubeLang,
): { ok: true; lang: AllowedYouTubeLang } | { ok: false; reason: string } {
  if (!entries.length) {
    return { ok: false, reason: "empty" };
  }

  const trimmedCode = (langCode ?? "").trim();
  if (trimmedCode && !isAllowedYouTubeLangCode(trimmedCode)) {
    return { ok: false, reason: "disallowed-lang-code:" + trimmedCode };
  }

  const script = classifyTextScript(entries);
  if (script === "forbidden") {
    return { ok: false, reason: "forbidden-script" };
  }

  let effective: AllowedYouTubeLang;
  if (script === "zh") {
    effective = "zh";
  } else if (script === "en") {
    effective = "en";
  } else {
    effective = trimmedCode && isChineseLangCode(trimmedCode) ? "zh" : "en";
  }

  if (expectedTarget && effective !== expectedTarget) {
    return { ok: false, reason: "target-mismatch:" + effective + "!=" + expectedTarget };
  }

  return { ok: true, lang: effective };
}

export function isAllowedYouTubeCapture(capture: Capture): boolean {
  if (capture.source.kind !== "youtube") return true;
  if (!capture.segments.length) return false;
  if (!isAllowedYouTubeLangCode(capture.language)) return false;
  const expected: AllowedYouTubeLang = isChineseLangCode(capture.language) ? "zh" : "en";
  return validateYouTubeTranscript(capture.language, capture.segments, expected).ok;
}
