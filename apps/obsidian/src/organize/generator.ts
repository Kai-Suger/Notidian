import { requestUrl } from "obsidian";
import { buildModelBody, buildOrganizeMessages, modelEndpoint, modelText, parseOrganizeResponse } from "@notidian/core";
import type { ModelConfig, OrganizeExcerpt } from "@notidian/core";
import { tokenizeSearchTerms } from "../vault/search";

export interface GeneratedSuggestion {
  id: string;
  addition: string;
  evidenceIds: string[];
}

/**
 * Selects the most relevant sections of a long target topic note instead of blindly
 * truncating at 12,000 chars: keeps the intro + all headings + paragraphs matching source terms.
 */
export function buildTargetExcerpt(snapshot: string, sourceTitle: string, limit = 14_000): string {
  if (snapshot.length <= limit) return snapshot;
  const terms = tokenizeSearchTerms(sourceTitle);
  const blocks = snapshot.split(/\n{2,}/u);
  const head = blocks.slice(0, 3).join("\n\n");
  const scored = blocks.slice(3).map((block, index) => {
    const lower = block.toLowerCase();
    const isHeading = /^#{1,6}\s/u.test(block.trim());
    let score = isHeading ? 3 : 0;
    for (const term of terms) {
      if (lower.includes(term)) score += 2;
    }
    return { block, index, score };
  });
  const selected = new Set<number>();
  let used = head.length;
  for (const item of scored.sort((a, b) => b.score - a.score)) {
    if (used + item.block.length + 2 > limit) continue;
    selected.add(item.index);
    used += item.block.length + 2;
  }
  const rest = blocks
    .slice(3)
    .filter((_, index) => selected.has(index))
    .join("\n\n");
  return [head, rest].filter(Boolean).join("\n\n").slice(0, limit);
}

export async function requestOrganizeSuggestion(params: {
  config: ModelConfig;
  apiKey: string | null;
  targetTitle: string;
  targetSnapshot: string;
  sourceTitle: string;
  excerpts: OrganizeExcerpt[];
}): Promise<GeneratedSuggestion> {
  const endpoint = modelEndpoint(params.config.endpoint);
  const isLocal = ["localhost", "127.0.0.1"].includes(endpoint.hostname);
  if (!params.apiKey && !isLocal) {
    throw new Error("请在 Notidian 设置中选择模型 API Key");
  }

  const messages = buildOrganizeMessages({
    target: params.targetTitle,
    existing: buildTargetExcerpt(params.targetSnapshot, params.sourceTitle),
    source: params.sourceTitle,
    excerpts: params.excerpts,
  });

  const doCall = async (structured: boolean) => {
    const response = await requestUrl({
      url: endpoint.href,
      method: "POST",
      contentType: "application/json",
      throw: false,
      headers: params.apiKey ? { Authorization: "Bearer " + params.apiKey } : {},
      body: JSON.stringify(
        buildModelBody(params.config, messages, structured, {
          temperature: 0.25,
          maxTokens: 2048,
        }),
      ),
    });
    if (response.status < 200 || response.status >= 300) {
      throw new Error("模型请求失败（HTTP " + response.status + "）");
    }
    return response.json as unknown;
  };

  let raw = await doCall(true);
  try {
    modelText(raw);
  } catch {
    raw = await doCall(false);
  }

  const allowedIds = new Set(params.excerpts.map((item) => item.id));
  const parsed = parseOrganizeResponse(raw, allowedIds);
  if (!parsed.addition) throw new Error("模型没有找到适合补入主题的新信息");
  if (!parsed.evidenceIds.length) throw new Error("建议缺少可追溯的引用，请重新生成");

  return {
    id: crypto.randomUUID(),
    addition: parsed.addition,
    evidenceIds: parsed.evidenceIds,
  };
}

export async function testObsidianModel(config: ModelConfig, apiKey: string | null): Promise<string> {
  const endpoint = modelEndpoint(config.endpoint);
  const isLocal = ["localhost", "127.0.0.1"].includes(endpoint.hostname);
  if (!apiKey && !isLocal) {
    throw new Error("请先选择模型 API Key");
  }
  const response = await requestUrl({
    url: endpoint.href,
    method: "POST",
    contentType: "application/json",
    throw: false,
    headers: apiKey ? { Authorization: "Bearer " + apiKey } : {},
    body: JSON.stringify(
      buildModelBody(config, [{ role: "user", content: "Reply with ok" }], false, {
        temperature: 0,
        maxTokens: 16,
      }),
    ),
  });
  if (response.status < 200 || response.status >= 300) {
    throw new Error("模型连接失败（HTTP " + response.status + "）");
  }
  return modelText(response.json);
}
