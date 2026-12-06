import type { Overview } from "./source";

export interface ChapterSpan {
  index: number;
  title: string;
  text: string;
  startMs: number;
  endMs: number;
  startPct: number;
  widthPct: number;
  color: string;
  isIntro?: boolean;
}

/**
 * Unified chapter bar color tuned for crisp legibility on both light & dark video pages and Reader themes.
 */
export const CHAPTER_PALETTE: readonly string[] = Object.freeze(["#3b82f6"]);

export const INTRO_CHAPTER_COLOR = "#3b82f6";

/**
 * Converts AI overview chapters into contiguous, proportional timeline spans summing to 100%.
 * Guarantees adjacent chapters never share the same color and handles missing/early/late timestamps safely.
 */
export function buildChapterTimeline(
  chapters: Overview["chapters"] | undefined,
  totalDurationMs?: number,
  introLabel = "开场",
): ChapterSpan[] {
  if (!chapters || !chapters.length) return [];

  const valid = chapters
    .map((ch) => ({
      title: String(ch.title || "").trim(),
      text: String(ch.text || "").trim(),
      startMs: typeof ch.startMs === "number" && Number.isFinite(ch.startMs) ? Math.max(0, Math.round(ch.startMs)) : -1,
    }))
    .filter((ch) => ch.title.length > 0 && ch.startMs >= 0)
    .sort((a, b) => a.startMs - b.startMs);

  if (!valid.length) return [];

  // Deduplicate chapters sharing virtually the same start timestamp (< 1s apart)
  const deduped: Array<{ title: string; text: string; startMs: number; isIntro?: boolean }> = [];
  for (const ch of valid) {
    const prev = deduped.at(-1);
    if (prev && Math.abs(ch.startMs - prev.startMs) < 1_000) {
      if (ch.text.length > prev.text.length) deduped[deduped.length - 1] = ch;
    } else {
      deduped.push(ch);
    }
  }

  const lastStart = deduped.at(-1)!.startMs;
  const duration =
    typeof totalDurationMs === "number" && Number.isFinite(totalDurationMs) && totalDurationMs > lastStart + 1_000
      ? Math.round(totalDurationMs)
      : Math.max(lastStart + 60_000, deduped.length * 30_000);

  // If the first chapter starts slightly after 0:00 (< 20s), snap it to 0:00 for a flush progress bar;
  // otherwise prepend a subtle intro segment so 0:00..firstStart is still covered cleanly.
  if (deduped[0]!.startMs > 0) {
    if (deduped[0]!.startMs < 20_000) {
      deduped[0] = { ...deduped[0]!, startMs: 0 };
    } else {
      deduped.unshift({
        title: introLabel,
        text: "",
        startMs: 0,
        isIntro: true,
      });
    }
  }

  let colorCursor = 0;
  return deduped.map((ch, idx) => {
    const startMs = Math.min(ch.startMs, duration);
    const nextStart = deduped[idx + 1]?.startMs;
    const endMs = nextStart !== undefined ? Math.max(startMs, Math.min(nextStart, duration)) : duration;
    const startPct = (startMs / duration) * 100;
    const widthPct = Math.max(0.5, ((endMs - startMs) / duration) * 100);
    const color = ch.isIntro
      ? INTRO_CHAPTER_COLOR
      : CHAPTER_PALETTE[colorCursor++ % CHAPTER_PALETTE.length]!;
    return {
      index: idx,
      title: ch.title,
      text: ch.text,
      startMs,
      endMs,
      startPct,
      widthPct,
      color,
      ...(ch.isIntro ? { isIntro: true } : {}),
    };
  });
}

export function findActiveChapter(spans: readonly ChapterSpan[], timeMs: number): ChapterSpan | undefined {
  if (!spans.length) return undefined;
  const safeTime = Math.max(0, timeMs);
  for (let i = spans.length - 1; i >= 0; i -= 1) {
    if (spans[i]!.startMs <= safeTime) return spans[i];
  }
  return spans[0];
}

/**
 * Extracts a concise single-sentence description for hover tooltips so previews stay crisp and scannable.
 */
export function summarizeOneSentence(text: string, maxCjkChars = 48, maxLatinChars = 96): string {
  const clean = String(text || "").replace(/\s+/gu, " ").trim();
  if (!clean) return "";
  const isCjk = /[\u3400-\u9fff]/u.test(clean);
  const match = clean.match(/^.+?(?:[。！？]|(?:\.\s|[!?]\s)|$)/u);
  let sentence = (match?.[0] ?? clean).trim();
  const limit = isCjk ? maxCjkChars : maxLatinChars;
  if (sentence.length > limit) {
    sentence = sentence.slice(0, limit).replace(/[，、；：,;:\s-]+$/u, "") + "…";
  }
  return sentence;
}
