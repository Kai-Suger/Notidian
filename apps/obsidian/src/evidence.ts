import { formatTime, parseSource, sourceLink } from "@notidian/core";
import type { Source } from "@notidian/core";

export interface Evidence {
  id: string;
  text: string;
  startMs?: number;
  section?: string;
}

const MAX_EVIDENCE_ITEMS = 96;

function timeFromLink(source: Source, link: string): number | undefined {
  const candidate = parseSource(link);
  if (!candidate || candidate.id !== source.id) return undefined;
  const raw = new URL(link).searchParams.get("t");
  if (!raw || !/^\d+s?$/u.test(raw)) return undefined;
  const seconds = Number(raw.replace(/s$/u, ""));
  return Number.isSafeInteger(seconds) && seconds <= 86_400 ? seconds * 1000 : undefined;
}

function downsampleEvenly<T>(items: T[], limit: number): T[] {
  if (items.length <= limit) return items;
  const result: T[] = [];
  const step = (items.length - 1) / (limit - 1);
  for (let i = 0; i < limit; i += 1) {
    result.push(items[Math.round(i * step)]!);
  }
  return result;
}

export function findEvidence(markdown: string, source: Source): Evidence[] {
  const body = markdown.replace(/^\uFEFF?---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/u, "");
  const timestamped: Array<{ text: string; startMs: number; priority: boolean; section?: string }> = [];
  const paragraphs: Array<{ text: string; section?: string }> = [];
  const used = new Set<string>();
  let currentSection = "";

  for (const rawLine of body.split(/\r?\n/u)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const headingMatch = /^#{1,6}\s+(.+)$/u.exec(trimmed);
    if (headingMatch?.[1]) {
      currentSection = headingMatch[1].trim();
      continue;
    }
    // Skip standalone "[Open source](...)" or video embed lines
    if (/^!?\[[^\]]*\]\(https?:\/\/[^\s)]+\)$/u.test(trimmed)) continue;

    // Format 1: `- [0:42](https://...) Text` (Notidian / standard bullet)
    const bulletMatch = /^\s*[-*>]?\s*\[[\d:]+\]\((https:\/\/[^\s)]+)\)\s+(.+)$/u.exec(rawLine);
    // Format 2: `> Quote text ([2:30](https://...))` (Legacy Notidian keyQuotes format)
    const legacyQuoteMatch = !bulletMatch
      ? /^\s*[-*>]?\s*(.+?)\s*\(\[[\d:]+\]\((https:\/\/[^\s)]+)\)\)\s*$/u.exec(rawLine)
      : null;

    if (bulletMatch || legacyQuoteMatch) {
      const link = bulletMatch ? bulletMatch[1]! : legacyQuoteMatch![2]!;
      const rawText = bulletMatch ? bulletMatch[2]! : legacyQuoteMatch![1]!;
      const startMs = timeFromLink(source, link);
      const text = rawText.trim().slice(0, 600);
      if (startMs === undefined || !text || used.has(text)) continue;
      used.add(text);
      const priority = /概览|overview|引用|quote|笔记|note|批注|annotation|划线|highlight/iu.test(currentSection);
      timestamped.push({ text, startMs, priority, section: currentSection || undefined });
      continue;
    }

    // Check if it's an external timestamped line for a different source — skip it
    if (/^\s*[-*>]?\s*\[[\d:]+\]\(https?:\/\//u.test(rawLine)) continue;

    const cleanPara = trimmed.replace(/^[-*>]\s+/u, "").trim();
    if (cleanPara && !used.has(cleanPara)) {
      used.add(cleanPara);
      paragraphs.push({ text: cleanPara.slice(0, 600), section: currentSection || undefined });
    }
  }

  const selected: Evidence[] = [];

  if (timestamped.length) {
    const priorityItems = timestamped.filter((item) => item.priority);
    const regularItems = timestamped.filter((item) => !item.priority);
    const remainingBudget = Math.max(0, MAX_EVIDENCE_ITEMS - priorityItems.length);
    const chosen = [
      ...priorityItems.slice(0, MAX_EVIDENCE_ITEMS),
      ...downsampleEvenly(regularItems, remainingBudget),
    ];
    chosen.forEach((item, index) => {
      selected.push({
        id: "S" + (index + 1),
        text: item.text,
        startMs: item.startMs,
        ...(item.section && { section: item.section }),
      });
    });
  }

  if (paragraphs.length) {
    if (!timestamped.length) {
      // Article / WeChat or unanchored note: keep per-paragraph granularity (P1, P2, ...)
      const chosenParas = downsampleEvenly(paragraphs, MAX_EVIDENCE_ITEMS);
      chosenParas.forEach((item, index) => {
        selected.push({
          id: "P" + (index + 1),
          text: item.text,
          ...(item.section && { section: item.section }),
        });
      });
    } else {
      // Summary/unanchored paragraphs alongside timestamped clips
      const merged = paragraphs.map((p) => p.text).join("\n").slice(0, 4_000);
      if (merged) selected.unshift({ id: "N1", text: merged });
    }
  }

  if (!selected.length && body.trim()) {
    selected.push({ id: "N1", text: body.trim().slice(0, 4_000) });
  }

  return selected;
}

export function evidenceLink(source: Source, evidence: Evidence) {
  return (
    "[" +
    (evidence.startMs === undefined ? (evidence.id.startsWith("P") ? "原文段落 " + evidence.id : "原始资料") : formatTime(evidence.startMs)) +
    "](" +
    sourceLink(source, evidence.startMs) +
    ")"
  );
}
