import { segmentId } from "./source";
import type { Segment } from "./source";

export interface RawCaptionEntry {
  text: string;
  startMs: number;
  durationMs?: number;
}

export interface SegmentLimits {
  minChars: number;
  idealChars: number;
  maxChars: number;
  maxMs: number;
}

export const DEFAULT_SEGMENT_LIMITS: Readonly<SegmentLimits> = Object.freeze({
  minChars: 60,
  idealChars: 180,
  maxChars: 320,
  maxMs: 20_000,
});

export interface CjkSegmentLimits extends SegmentLimits {
  pauseBreakMs: number;
  hardPauseMs: number;
}

export const CJK_SEGMENT_LIMITS: Readonly<CjkSegmentLimits> = Object.freeze({
  minChars: 20,
  idealChars: 56,
  maxChars: 105,
  maxMs: 14_000,
  pauseBreakMs: 680,
  hardPauseMs: 1_350,
});

export const BILIBILI_SEGMENT_VERSION = 2;

export function stripSpeakerMarker(text: string): string {
  return String(text || "").replace(/(?:^|\s)>>\s*/gu, " ").trim();
}

export function normalizeCaptionText(text: string): string {
  return stripSpeakerMarker(text)
    .replace(/\s+/gu, " ")
    .replace(/([\u3400-\u9fff])\s+([\u3400-\u9fff])/gu, "$1$2")
    .replace(/([，。；：！？])\s+(?=[\u3400-\u9fff])/gu, "$1")
    .replace(/\s+([,.;:!?，。；：！？])/gu, "$1")
    .trim();
}

export function splitOversizedThought(text: string, maxChars: number): string[] {
  const parts: string[] = [];
  let rest = normalizeCaptionText(text);

  while (rest.length > maxChars) {
    const windowText = rest.slice(0, maxChars + 1);
    const lowerBound = Math.floor(maxChars * 0.55);
    let cut = -1;

    for (const pattern of [/[;:；：]\s*/gu, /[,，]\s*/gu, /\s/gu]) {
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(windowText))) {
        if (match.index >= lowerBound) cut = match.index + match[0].length;
      }
      if (cut > 0) break;
    }

    if (cut <= 0) cut = maxChars;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }

  if (rest) parts.push(rest);
  return parts;
}

/**
 * Normalizes raw caption entries, strips speaker markers (`>> `), sorts by startMs,
 * and infers missing/zero duration from the next entry's startMs.
 */
export function prepareRawCaptions(entries: RawCaptionEntry[]): Array<{ text: string; startMs: number; durationMs: number }> {
  const cleaned = entries
    .map((entry) => ({
      text: normalizeCaptionText(entry.text),
      startMs: Number.isFinite(entry.startMs) ? Math.max(0, Math.round(entry.startMs)) : -1,
      durationMs: Number.isFinite(entry.durationMs) ? Math.max(0, Math.round(entry.durationMs!)) : 0,
    }))
    .filter((entry) => entry.text.length > 0 && entry.startMs >= 0)
    .sort((a, b) => a.startMs - b.startMs);

  for (let i = 0; i < cleaned.length; i += 1) {
    const current = cleaned[i]!;
    if (current.durationMs <= 0) {
      const next = cleaned[i + 1];
      if (next && next.startMs > current.startMs) {
        current.durationMs = Math.min(12_000, next.startMs - current.startMs);
      } else {
        current.durationMs = 2_000;
      }
    }
  }
  return cleaned;
}

/**
 * Reconstructs complete sentences across raw caption boundaries (ported from Notidian's
 * `groupTranscriptEntries`). Each grouped segment keeps the startMs of the first caption
 * contributing text and interpolates timestamps when a multi-sentence caption is split.
 */
export function groupTranscriptEntries(
  entries: RawCaptionEntry[],
  limits: SegmentLimits = DEFAULT_SEGMENT_LIMITS,
): Segment[] {
  const prepared = prepareRawCaptions(entries);
  if (!prepared.length) return [];

  interface Piece {
    text: string;
    startMs: number;
    endMs: number;
    semanticEnd: boolean;
    clauseEnd: boolean;
  }

  const pieces: Piece[] = [];
  for (const entry of prepared) {
    const { text, startMs, durationMs } = entry;
    const sentenceParts =
      text.match(/[^.!?;:,。！？；：，]+(?:[.!?;:,。！？；：，]+["')\]”’）】」』]*|$)/gu) || [text];
    let consumedChars = 0;

    for (const sentencePart of sentenceParts) {
      const cleanPart = normalizeCaptionText(sentencePart);
      if (!cleanPart) continue;
      const oversizedParts = splitOversizedThought(cleanPart, limits.maxChars);
      for (const part of oversizedParts) {
        const startRatio = text.length ? Math.min(1, consumedChars / text.length) : 0;
        const endRatio = text.length ? Math.min(1, (consumedChars + part.length) / text.length) : 1;
        const pieceStart = Math.round(startMs + durationMs * startRatio);
        const pieceEnd = Math.max(pieceStart, Math.round(startMs + durationMs * endRatio));
        pieces.push({
          text: part,
          startMs: pieceStart,
          endMs: pieceEnd,
          semanticEnd: /[.!?。！？]["')\]”’）】」』]*$/u.test(part) || oversizedParts.length > 1,
          clauseEnd: /[;:,；：，]["')\]”’）】」』]*$/u.test(part),
        });
        consumedChars += part.length + 1;
      }
    }
  }

  const grouped: Segment[] = [];
  let current: { startMs: number; endMs: number; text: string } | null = null;

  const flush = () => {
    if (!current || !current.text.trim()) return;
    const index = grouped.length;
    const text = normalizeCaptionText(current.text);
    grouped.push({
      id: segmentId(current.startMs, index),
      text,
      startMs: current.startMs,
      endMs: Math.max(current.startMs, current.endMs),
    });
    current = null;
  };

  for (const piece of pieces) {
    if (!current) {
      current = { startMs: piece.startMs, endMs: piece.endMs, text: "" };
    }
    current.text = normalizeCaptionText(current.text ? current.text + " " + piece.text : piece.text);
    current.endMs = Math.max(current.endMs, piece.endMs);
    const elapsed = Math.max(0, piece.startMs - current.startMs);
    const comfortablySized = current.text.length >= limits.minChars;
    const reachedIdeal = current.text.length >= limits.idealChars;
    const atNaturalBoundary =
      piece.semanticEnd ||
      (piece.clauseEnd &&
        (reachedIdeal || current.text.length >= limits.maxChars || elapsed >= limits.maxMs));
    const reachedGuardrail =
      atNaturalBoundary && (current.text.length >= limits.maxChars || elapsed >= limits.maxMs);
    const reachedHardGuardrail =
      current.text.length >= Math.round(limits.maxChars * 1.2) || elapsed >= limits.maxMs + 5_000;

    if (
      (atNaturalBoundary && (comfortablySized || elapsed >= 8_000)) ||
      (atNaturalBoundary && reachedIdeal) ||
      reachedGuardrail ||
      reachedHardGuardrail
    ) {
      flush();
    }
  }
  flush();

  return grouped;
}

const CJK_SENTENCE_END = /[.!?。！？…]["')\]”’）】」』]*$/u;
const CJK_CONTINUATION_END = /[，、；：,:—–-]["')\]”’）】」』]*$/u;
const CJK_ANY_PUNCT_END = /[，。！？；：、,.!?;:—–…-]["')\]”’）】」』]*$/u;
const CJK_ANY_PUNCT_START = /^[，。！？；：、,.!?;:—–…-]/u;
const CJK_DISCOURSE_STARTER =
  /^(?:首先|其次|再次|另外|此外|不过|但是|然而|所以|因此|那么|接下来|下面我们|现在我们|今天我们|最后|总之|总结一下|其实|当然|比如|例如|第一|第二|第三|第四|第五|好[，、]?那|好了|大家好|欢迎来到|说到这里|问题来了|重点来了|注意[，、]?)/u;
const CJK_CLAUSE_CONNECTOR_START =
  /^(?:但是|不过|然而|所以|因此|而且|并且|或者|还是|如果|虽然|因为|其实|然后|接着|于是|另外|比如|例如|首先|其次|最后|总之|那么|同时|换句话说|也就是说|比如说|尤其是|特别是|主要是|基本上|简单来说|总的来说)/u;
const CJK_CLAUSE_PARTICLE_END = /(?:呢|吧|嘛|啊|呀|哦|的话|之后|以后|时候)$/u;
const CJK_DANGLING_MODIFIER_END =
  /(?:的|地|得|了|着|过|在|把|被|给|对|向|从|为|与|和|跟|及|或|让|使|将|用|按|以|很|非常|特别|最|更|比较|一个|一种|一些|这个|那个|这些|那些|每个|所有|任何)$/u;

function cjkRatioOf(entries: Array<{ text: string }>): number {
  let cjk = 0;
  let dense = 0;
  for (const entry of entries) {
    for (const ch of entry.text) {
      if (/\s/u.test(ch)) continue;
      dense += 1;
      if (/[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/u.test(ch)) cjk += 1;
    }
  }
  return dense > 0 ? cjk / dense : 0;
}

function joinCjkFragments(accumulated: string, lastPiece: string, next: string, gapMs: number): string {
  const left = accumulated.trim();
  const prev = lastPiece.trim();
  const right = next.trim();
  if (!left) return right;
  if (!right) return left;
  if (CJK_ANY_PUNCT_END.test(left) || CJK_ANY_PUNCT_START.test(right)) {
    return normalizeCaptionText(left + right);
  }
  const shouldInsertComma =
    (gapMs >= 300 && prev.length >= 6 && !CJK_DANGLING_MODIFIER_END.test(prev)) ||
    (prev.length >= 6 && CJK_CLAUSE_PARTICLE_END.test(prev)) ||
    (prev.length >= 5 && CJK_CLAUSE_CONNECTOR_START.test(right)) ||
    (prev.length >= 9 && right.length >= 8 && !CJK_DANGLING_MODIFIER_END.test(prev));

  if (shouldInsertComma) {
    return normalizeCaptionText(left + "，" + right);
  }
  return normalizeCaptionText(left + " " + right);
}

/**
 * Reconstructs complete, readable sentences from fragmented Bilibili captions (both punctuated
 * short cues and unpunctuated AI ASR cues) using punctuation boundaries, speaker pause gaps,
 * and Chinese discourse markers while preserving exact start/end timestamps.
 * Falls back to `groupTranscriptEntries` automatically for non-CJK videos.
 */
export function groupBilibiliEntries(
  entries: RawCaptionEntry[],
  limits: CjkSegmentLimits = CJK_SEGMENT_LIMITS,
): Segment[] {
  const prepared = prepareRawCaptions(entries);
  if (!prepared.length) return [];
  if (cjkRatioOf(prepared) < 0.25) {
    return groupTranscriptEntries(entries, DEFAULT_SEGMENT_LIMITS);
  }

  interface Piece {
    text: string;
    startMs: number;
    endMs: number;
  }

  const pieces: Piece[] = [];
  for (const entry of prepared) {
    const { text, startMs, durationMs } = entry;
    // Split multi-sentence cues on strong sentence enders so distinct sentences never glue blindly
    const sentenceParts =
      text.match(/[^.!?。！？…]+(?:[.!?。！？…]+["')\]”’）】」』]*|$)/gu) || [text];
    let consumed = 0;
    for (const rawPart of sentenceParts) {
      const cleanPart = normalizeCaptionText(rawPart);
      if (!cleanPart) continue;
      const chunks = splitOversizedThought(cleanPart, limits.maxChars);
      for (const chunk of chunks) {
        const startRatio = text.length ? Math.min(1, consumed / text.length) : 0;
        const endRatio = text.length ? Math.min(1, (consumed + chunk.length) / text.length) : 1;
        const pieceStart = Math.round(startMs + durationMs * startRatio);
        const pieceEnd = Math.max(pieceStart, Math.round(startMs + durationMs * endRatio));
        pieces.push({ text: chunk, startMs: pieceStart, endMs: pieceEnd });
        consumed += chunk.length;
      }
    }
  }

  const grouped: Segment[] = [];
  let current: { startMs: number; endMs: number; text: string; lastPieceText: string } | null = null;

  const flush = () => {
    if (!current || !current.text.trim()) return;
    const index = grouped.length;
    grouped.push({
      id: segmentId(current.startMs, index),
      text: normalizeCaptionText(current.text),
      startMs: current.startMs,
      endMs: Math.max(current.startMs, current.endMs),
    });
    current = null;
  };

  for (let i = 0; i < pieces.length; i += 1) {
    const piece = pieces[i]!;
    const nextPiece = pieces[i + 1];
    const gapFromPrev = current ? Math.max(0, piece.startMs - current.endMs) : 0;
    const gapToNext = nextPiece ? Math.max(0, nextPiece.startMs - piece.endMs) : Infinity;

    if (!current) {
      current = {
        startMs: piece.startMs,
        endMs: piece.endMs,
        text: piece.text,
        lastPieceText: piece.text,
      };
    } else {
      current.text = joinCjkFragments(current.text, current.lastPieceText, piece.text, gapFromPrev);
      current.endMs = Math.max(current.endMs, piece.endMs);
      current.lastPieceText = piece.text;
    }

    const len = current.text.length;
    const elapsed = Math.max(0, current.endMs - current.startMs);
    const endsWithSentence = CJK_SENTENCE_END.test(piece.text);
    const endsWithContinuation = CJK_CONTINUATION_END.test(piece.text);
    const nextStartsNewSentence = !nextPiece || CJK_DISCOURSE_STARTER.test(nextPiece.text);

    const hitHardGuardrail = len >= limits.maxChars || elapsed >= limits.maxMs;
    const hitHardPause = gapToNext >= limits.hardPauseMs && !(endsWithContinuation && len < limits.minChars);
    const hitSentenceBoundary =
      endsWithSentence && (len >= limits.minChars || nextStartsNewSentence || gapToNext >= 350);
    const hitPauseBoundary =
      !endsWithContinuation && gapToNext >= limits.pauseBreakMs && (len >= limits.minChars || nextStartsNewSentence);
    const hitDiscourseBoundary = !endsWithContinuation && nextStartsNewSentence && len >= 16;
    const hitClauseIdeal = endsWithContinuation && (len >= limits.idealChars || elapsed >= 10_000);
    const hitRunOnSoftBreak =
      !endsWithContinuation &&
      ((len >= Math.round(limits.idealChars * 1.15) && gapToNext >= 220) ||
        len >= Math.round(limits.maxChars * 0.8));

    if (
      hitHardGuardrail ||
      hitHardPause ||
      hitSentenceBoundary ||
      hitPauseBoundary ||
      hitDiscourseBoundary ||
      hitClauseIdeal ||
      hitRunOnSoftBreak
    ) {
      flush();
    }
  }
  flush();

  return grouped;
}

/**
 * Displays one row per caption event (preserved for raw/legacy alignment tests).
 */
export function passthroughTranscriptEntries(entries: RawCaptionEntry[]): Segment[] {
  const prepared = prepareRawCaptions(entries);
  return prepared.map((entry, index) => ({
    id: segmentId(entry.startMs, index),
    text: entry.text,
    startMs: entry.startMs,
    endMs: entry.startMs + entry.durationMs,
  }));
}
