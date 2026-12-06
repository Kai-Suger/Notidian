import type { App, CachedMetadata, TFile } from "obsidian";

export function isAllowedPath(path: string, excludedFolders: string): boolean {
  const prefixes = excludedFolders
    .split(/\r?\n/u)
    .map((part) => part.trim().replace(/^\/+|\/+$/gu, ""))
    .filter(Boolean);
  return !prefixes.some((prefix) => path === prefix || path.startsWith(prefix + "/"));
}

/**
 * CJK-aware tokenization: extracts Latin/alphanumeric words (>=2 chars)
 * plus 2-character CJK bigrams so unspaced Chinese titles match reliably.
 */
export function tokenizeSearchTerms(text: string): Set<string> {
  const lower = text.toLowerCase();
  const terms = new Set<string>();
  for (const match of lower.matchAll(/[a-z0-9]{2,}/gu)) {
    terms.add(match[0]);
  }
  for (const run of lower.matchAll(/[\u3400-\u9fff]{2,}/gu)) {
    const value = run[0];
    if (value.length <= 4) terms.add(value);
    for (let i = 0; i < value.length - 1; i += 1) {
      terms.add(value.slice(i, i + 2));
    }
  }
  return terms;
}

function normalizeTag(raw: string): string {
  const clean = raw.trim().replace(/^#+/u, "").toLowerCase();
  return clean ? "#" + clean : "";
}

/**
 * Extracts both inline `#tags` AND YAML frontmatter `tags` / `tag` entries
 * (matching Obsidian's `getAllTags` while remaining pure and unit-testable).
 */
export function extractAllTags(cache?: CachedMetadata | null): string[] {
  if (!cache) return [];
  const tags = new Set<string>();
  for (const item of cache.tags ?? []) {
    const normalized = normalizeTag(item.tag);
    if (normalized) tags.add(normalized);
  }
  const fm = cache.frontmatter as Record<string, unknown> | undefined;
  const rawFm = fm?.tags ?? fm?.tag;
  if (typeof rawFm === "string") {
    for (const part of rawFm.split(/[\s,，]+/u)) {
      const normalized = normalizeTag(part);
      if (normalized) tags.add(normalized);
    }
  } else if (Array.isArray(rawFm)) {
    for (const item of rawFm) {
      if (typeof item !== "string") continue;
      const normalized = normalizeTag(item);
      if (normalized) tags.add(normalized);
    }
  }
  return [...tags];
}

export function extractAliases(frontmatter: Record<string, unknown> | undefined): string[] {
  if (!frontmatter) return [];
  const raw = frontmatter.aliases ?? frontmatter.alias;
  if (typeof raw === "string") return raw.split(/[,，]/u).map((s) => s.trim()).filter(Boolean);
  if (Array.isArray(raw)) return raw.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
  return [];
}

export interface RankedTopic {
  file: TFile;
  score: number;
}

export function rankTopicCandidates(app: App, sourceFile: TFile, excludedFolders: string): RankedTopic[] {
  const sourceCache = app.metadataCache.getFileCache(sourceFile);
  const sourceTags = new Set(extractAllTags(sourceCache));
  const sourceAliases = extractAliases(sourceCache?.frontmatter as Record<string, unknown> | undefined);
  const sourceTerms = tokenizeSearchTerms([sourceFile.basename, ...sourceAliases].join(" "));
  const outgoingLinks = app.metadataCache.resolvedLinks[sourceFile.path] ?? {};

  return app.vault
    .getMarkdownFiles()
    .filter((file) => file !== sourceFile && isAllowedPath(file.path, excludedFolders))
    .map((file) => {
      const cache = app.metadataCache.getFileCache(file);
      const tags = extractAllTags(cache);
      const aliases = extractAliases(cache?.frontmatter as Record<string, unknown> | undefined);
      const headings = cache?.headings?.map(({ heading }) => heading) ?? [];
      const haystack = [file.basename, ...aliases, ...headings].join(" ").toLowerCase();
      const incomingFromCandidate = app.metadataCache.resolvedLinks[file.path]?.[sourceFile.path] ?? 0;

      let score = 0;
      if (outgoingLinks[file.path]) score += 6;
      if (incomingFromCandidate > 0) score += 5;
      for (const tag of tags) {
        if (sourceTags.has(tag)) score += 3;
      }
      for (const term of sourceTerms) {
        if (haystack.includes(term)) score += 1;
      }
      return { file, score };
    })
    .sort((left, right) => right.score - left.score);
}

/**
 * Finds other vault notes that already imported the same canonical `source_id`
 * (per architecture spec: warn user about duplicate source files).
 */
export function findDuplicateSourceNotes(
  app: App,
  sourceFile: TFile,
  sourceId: string,
  excludedFolders: string,
): TFile[] {
  return app.vault.getMarkdownFiles().filter((file) => {
    if (file === sourceFile || !isAllowedPath(file.path, excludedFolders)) return false;
    const fm = app.metadataCache.getFileCache(file)?.frontmatter as Record<string, unknown> | undefined;
    return fm?.source_id === sourceId;
  });
}
