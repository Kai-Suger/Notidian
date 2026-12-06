import { describe, expect, it } from "vitest";
import { parseSource, renderCaptureMarkdown } from "@notidian/core";
import { evidenceLink, findEvidence } from "./evidence";
import { extractAllTags, tokenizeSearchTerms } from "./vault/search";

describe("Obsidian evidence extraction & ranking", () => {
  it("resolves a clip citation from Chrome's actual output instead of trusting a model URL", () => {
    const source = parseSource("https://youtu.be/EXAMPLE0001")!;
    const markdown =
      renderCaptureMarkdown(
        {
          source,
          title: "示例",
          author: "",
          language: "zh",
          segments: [{ id: "t:42000:0", startMs: 42_000, text: "把实验结果留给后续比较。" }],
        },
        { includeTranscript: true },
      ) + "- [0:43](https://www.youtube.com/watch?v=EXAMPLE0002&t=43s) 外部内容\n";
    const evidence = findEvidence(markdown, source);
    expect(evidence).toEqual([{ id: "S1", startMs: 42_000, text: "把实验结果留给后续比较。", section: "字幕" }]);
    expect(evidenceLink(source, evidence[0]!)).toBe("[0:42](https://www.youtube.com/watch?v=EXAMPLE0001&t=42s)");
  });

  it("extracts legacy Notidian quotes, per-paragraph WeChat citations, and handles >24 entries", () => {
    const yt = parseSource("https://www.youtube.com/watch?v=EXAMPLE0001")!;
    const legacyMd =
      "---\nsite: youtube\nurl: https://www.youtube.com/watch?v=EXAMPLE0001\n---\n\n" +
      "## Key quotes\n> Great insight ([2:30](https://www.youtube.com/watch?v=EXAMPLE0001&t=150s))\n\n" +
      "## Transcript\n" +
      Array.from({ length: 40 }, (_, i) => `- [0:${String(i).padStart(2, "0")}](https://www.youtube.com/watch?v=EXAMPLE0001&t=${i}s) Line ${i}`).join("\n");
    const ytEvidence = findEvidence(legacyMd, yt);
    expect(ytEvidence.length).toBeGreaterThan(24);
    expect(ytEvidence[0]?.text).toBe("Great insight");
    expect(ytEvidence[0]?.startMs).toBe(150_000);

    const wx = parseSource("https://mp.weixin.qq.com/s/ARTICLE_0001")!;
    const wxMd = "---\nnotidian_schema: 1\nsource_type: wechat\nsource_id: wechat:ARTICLE_0001\nsource_url: https://mp.weixin.qq.com/s/ARTICLE_0001\n---\n\n## 正文\n\n第一段核心观点。\n\n第二段实验数据。\n";
    const wxEvidence = findEvidence(wxMd, wx);
    expect(wxEvidence.map((e) => e.id)).toEqual(["P1", "P2"]);
    expect(evidenceLink(wx, wxEvidence[0]!)).toBe("[原文段落 P1](https://mp.weixin.qq.com/s/ARTICLE_0001)");
  });

  it("tokenizes mixed CJK & Latin titles and extracts both frontmatter and inline tags", () => {
    const terms = tokenizeSearchTerms("Chrome 扩展开发实践");
    expect(terms.has("chrome")).toBe(true);
    expect(terms.has("扩展")).toBe(true);
    expect(terms.has("开发")).toBe(true);

    const tags = extractAllTags({
      frontmatter: { tags: ["Chrome", "Extension"] },
      tags: [{ tag: "#manifest", position: { start: { line: 0, col: 0, offset: 0 }, end: { line: 0, col: 0, offset: 0 } } }],
    });
    expect(tags).toEqual(["#manifest", "#chrome", "#extension"]);
  });
});
