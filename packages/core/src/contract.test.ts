import { describe, expect, it } from "vitest";
import {
  BUILTIN_TEMPLATES,
  appendSuggestion,
  buildChapterTimeline,
  buildModelBody,
  buildOrganizeMessages,
  findActiveChapter,
  formatTime,
  groupBilibiliEntries,
  groupTranscriptEntries,
  makeObsidianUri,
  modelEndpoint,
  parseLooseJson,
  parseOrganizeResponse,
  parseSource,
  readSource,
  renderCaptureMarkdown,
  renderTemplateBlock,
  sourceLink,
  summarizeOneSentence,
} from "./index";
import type { Capture } from "./index";

describe("capture format & source parsing", () => {
  it("round trips Bilibili part identity and timestamp links", () => {
    const source = parseSource("https://www.bilibili.com/video/BV1234567890?p=2&share_source=x")!;
    const capture: Capture = {
      source,
      title: "讲义：索引",
      author: "测试",
      language: "zh",
      segments: [{ id: "t:1570:0", text: "一个可复用的概念", startMs: 1_570 }],
    };
    const markdown = renderCaptureMarkdown(capture, { includeTranscript: true, properties: { tags: ["SQL"] } });
    expect(readSource(markdown)).toEqual(source);
    expect(markdown).toContain("[0:01](https://www.bilibili.com/video/BV1234567890?p=2&t=1)");
    expect(source.id).toBe("bilibili:BV1234567890:p2");
  });

  it("recognizes a legacy export and rejects a mismatched versioned source", () => {
    const legacy = "---\nsite: youtube\nurl: https://www.youtube.com/watch?v=EXAMPLE0001\n---\n\n# Test";
    expect(readSource(legacy)?.id).toBe("youtube:EXAMPLE0001");
    expect(readSource(legacy.replace("site: youtube", "site: bilibili"))).toBeNull();
    const legacyNoSite = "---\nurl: https://www.youtube.com/watch?v=EXAMPLE0001\n---\n\n# Test";
    expect(readSource(legacyNoSite)?.id).toBe("youtube:EXAMPLE0001");
    const capture = { source: readSource(legacy)!, title: "Example", author: "", language: "en", segments: [] };
    const markdown = renderCaptureMarkdown(capture, { includeTranscript: false });
    expect(readSource(markdown.replace("youtube:EXAMPLE0001", "youtube:EXAMPLE0002"))).toBeNull();
  });

  it("retains article identity (short & query form) and rejects lookalike sites", () => {
    const article = parseSource("https://mp.weixin.qq.com/s/ARTICLE_example?scene=99")!;
    expect(article.id).toBe("wechat:ARTICLE_example");
    expect(sourceLink(article, 11_000)).toBe("https://mp.weixin.qq.com/s/ARTICLE_example");

    const queryArticle = parseSource("https://mp.weixin.qq.com/s?__biz=MzA1==&mid=100&idx=1&sn=abc&chksm=ignore")!;
    expect(queryArticle.kind).toBe("wechat");
    expect(queryArticle.id).toBe("wechat:MzA1%3D%3D:100:1");

    expect(parseSource("https://www.youtube.com/shorts/EXAMPLE0001")?.id).toBe("youtube:EXAMPLE0001");
    expect(parseSource("https://www.youtube.com/live/EXAMPLE0001?si=abc")?.id).toBe("youtube:EXAMPLE0001");
    expect(parseSource("https://music.youtube.com/watch?v=EXAMPLE0001")?.id).toBe("youtube:EXAMPLE0001");
    expect(parseSource("https://www.youtube.com/embed/EXAMPLE0001")?.id).toBe("youtube:EXAMPLE0001");
    expect(parseSource("https://www.youtube.com.example.org/watch?v=EXAMPLE0001")).toBeNull();
    expect(parseSource("https://user:password@www.youtube.com/watch?v=EXAMPLE0001")).toBeNull();
  });

  it("formats hours and validates Obsidian URIs including silent flag and absolute path guard", () => {
    expect(formatTime(3_661_000)).toBe("1:01:01");
    expect(makeObsidianUri("Reading/Note.md", "MyVault", true)).toBe(
      "obsidian://new?file=Reading%2FNote.md&clipboard=true&vault=MyVault&silent=true",
    );
    expect(() => makeObsidianUri("Note.md", "/Users/kai/Vault")).toThrow();
    expect(() => makeObsidianUri("Note.md", "C:\\Users\\Vault")).toThrow();
  });
});

describe("transcript segmentation", () => {
  it("strips >> markers, infers missing duration, normalizes CJK spaces, and groups sentences", () => {
    const grouped = groupTranscriptEntries([
      { text: ">> 欢迎来到 本期节目，今天我们聊一聊", startMs: 0, durationMs: 0 },
      { text: "Chrome 扩展开发的核心架构设计。", startMs: 3_000, durationMs: 4_000 },
      { text: "下一段开始了，而且内容非常丰富，包含很多关于 TypeScript 与插件契约的实践细节。", startMs: 8_000, durationMs: 5_000 },
    ]);
    expect(grouped.length).toBeGreaterThanOrEqual(1);
    expect(grouped[0]?.text).not.toContain(">>");
    expect(grouped[0]?.text).toContain("欢迎来到本期节目");
    expect(grouped[0]?.startMs).toBe(0);
    expect((grouped[0]?.endMs ?? 0)).toBeGreaterThan(0);
  });

  it("reconstructs complete Bilibili sentences from fragmented punctuated & unpunctuated cues", () => {
    const punctuated = groupBilibiliEntries([
      { text: "我们应该选择哪一个版号", startMs: 5_000, durationMs: 2_000 },
      { text: "软注备案又分别都是什么？", startMs: 7_000, durationMs: 3_000 },
      { text: "哪些平台需要这些资质？", startMs: 10_000, durationMs: 2_000 },
      { text: "今天我们就按移动端、", startMs: 12_000, durationMs: 2_000 },
      { text: "电脑端和主机端来给大家拆解一下。", startMs: 14_000, durationMs: 3_000 },
    ]);
    expect(punctuated).toHaveLength(3);
    expect(punctuated[0]).toMatchObject({
      startMs: 5_000,
      text: "我们应该选择哪一个版号，软注备案又分别都是什么？",
    });
    expect(punctuated[1]).toMatchObject({
      startMs: 10_000,
      text: "哪些平台需要这些资质？",
    });
    expect(punctuated[2]).toMatchObject({
      startMs: 12_000,
      text: "今天我们就按移动端、电脑端和主机端来给大家拆解一下。",
    });

    const unpunctuated = groupBilibiliEntries([
      { text: "用 AI 做出第一个游戏后", startMs: 0, durationMs: 2_000 },
      { text: "到底应该去哪里上架呢", startMs: 2_100, durationMs: 2_000 },
      { text: "首先我们要搞清楚国内和海外的区别", startMs: 5_000, durationMs: 2_500 },
      { text: "这是一个非常好的", startMs: 7_600, durationMs: 1_200 },
      { text: "切入点", startMs: 8_850, durationMs: 1_000 },
    ]);
    expect(unpunctuated).toHaveLength(2);
    expect(unpunctuated[0]?.text).toBe("用 AI 做出第一个游戏后，到底应该去哪里上架呢");
    expect(unpunctuated[1]?.startMs).toBe(5_000);
    // Must not insert a false comma after dangling modifier "的"
    expect(unpunctuated[1]?.text).toContain("这是一个非常好的切入点");
  });
});

describe("rich template engine & localized markdown export", () => {
  it("evaluates conditionals, loops, filters, inline highlights, and English headings", () => {
    const source = parseSource("https://www.youtube.com/watch?v=EXAMPLE0001")!;
    const capture: Capture = {
      source,
      title: "Build Extensions",
      author: "Alice",
      language: "en",
      segments: [{ id: "t:10000:0", startMs: 10_000, text: "Always validate message origins." }],
    };
    const md = renderCaptureMarkdown(capture, {
      includeTranscript: true,
      locale: "en",
      highlightBehavior: "inline",
      annotations: [
        { id: "h1", kind: "highlight", text: "validate message origins", segmentId: "t:10000:0", startMs: 10_000, createdAt: 1 },
      ],
      overview: {
        summary: "Security basics.",
        chapters: [{ title: "Origins", text: "Check sender.", startMs: 10_000 }],
        quotes: [{ text: "Always validate message origins.", startMs: 10_000 }],
      },
      noteTemplate: BUILTIN_TEMPLATES[0],
    });
    expect(md).toContain("![Build Extensions](https://www.youtube.com/watch?v=EXAMPLE0001)");
    expect(md).toContain("> Always validate message origins. ([0:10](https://www.youtube.com/watch?v=EXAMPLE0001&t=10s))");
    expect(md).toContain("Always ==validate message origins==.");

    const rendered = renderTemplateBlock(
      '{{#if tags}}{{tags:join:", "}}{{else}}none{{/if}} · {{name:upper}} · {{prompt:takeaway}}',
      { tags: ["a", "b"], name: "demo", "prompt:takeaway": "Key point" },
    );
    expect(rendered).toBe("a, b · DEMO · Key point");
  });
});

describe("approved vault writes", () => {
  const prior = "# 研究主题\n\n已有内容。";
  const proposal = {
    id: "suggestion-1",
    addition: "- **核心结论**：参考 [[前置笔记]]。",
    links: ["[0:02](https://youtu.be/EXAMPLE0001?t=2)"],
  };

  it("preserves markdown & wikilinks, rejects stale previews, and deduplicates repeats", () => {
    expect(appendSuggestion(prior + "\n另一次编辑", prior, proposal).status).toBe("stale");
    const applied = appendSuggestion(prior, prior, proposal);
    expect(applied.status).toBe("applied");
    expect(applied.markdown).toContain("- **核心结论**：参考 [[前置笔记]]。");
    expect(applied.markdown).toContain(proposal.links[0]);
    expect(appendSuggestion(applied.markdown, prior, proposal)).toEqual({
      status: "already-applied",
      markdown: applied.markdown,
    });
  });
});

describe("model helpers & organize contract", () => {
  it("validates endpoints, configures DeepSeek thinking disabled, and parses loose JSON", () => {
    expect(modelEndpoint("https://example.com/v1/").href).toBe("https://example.com/v1/chat/completions");
    expect(modelEndpoint("http://localhost:11434/v1/chat/completions").port).toBe("11434");
    expect(() => modelEndpoint("http://example.com/v1")).toThrow();
    expect(() => modelEndpoint("https://foo:bar@example.com")).toThrow();

    const body = buildModelBody(
      { endpoint: "https://api.deepseek.com", model: "deepseek-v4-flash" },
      [{ role: "user", content: "hi" }],
      true,
      { temperature: 0.1, maxTokens: 512 },
    );
    expect(body).toMatchObject({
      model: "deepseek-v4-flash",
      temperature: 0.1,
      max_tokens: 512,
      thinking: { type: "disabled" },
    });

    const loose = parseLooseJson('Here is JSON:\n```json\n{"addition": "Hello", "evidenceIds": ["S1",],}\n```');
    expect(loose).toEqual({ addition: "Hello", evidenceIds: ["S1"] });

    const msgs = buildOrganizeMessages({
      target: "Topic",
      existing: "Body",
      source: "Source",
      excerpts: [{ id: "S1", text: "Fact" }],
    });
    expect(msgs).toHaveLength(2);
    const parsed = parseOrganizeResponse(
      { choices: [{ message: { content: '{"addition":"New fact","evidenceIds":["S1","FAKE"]}' } }] },
      new Set(["S1"]),
    );
    expect(parsed).toEqual({ addition: "New fact", evidenceIds: ["S1"] });
  });
});

describe("video chapter timeline", () => {
  it("builds contiguous colored spans summing to 100% and resolves active chapter", () => {
    const spans = buildChapterTimeline(
      [
        { title: "上架平台对比", text: "对比 Steam 与 TapTap", startMs: 120_000 },
        { title: "版号与资质", text: "介绍软著与备案要求", startMs: 5_000 },
        { title: "总结建议", text: "独立开发者起步路线", startMs: 240_000 },
      ],
      300_000,
    );
    expect(spans).toHaveLength(3);
    // First chapter (< 20s) snaps cleanly to 0:00
    expect(spans[0]).toMatchObject({ title: "版号与资质", startMs: 0, endMs: 120_000, startPct: 0, widthPct: 40 });
    expect(spans[1]).toMatchObject({ title: "上架平台对比", startMs: 120_000, endMs: 240_000, startPct: 40, widthPct: 40 });
    expect(spans[2]).toMatchObject({ title: "总结建议", startMs: 240_000, endMs: 300_000, startPct: 80, widthPct: 20 });
    // All chapters share a unified progress bar color
    expect(spans[0]!.color).toBe(spans[1]!.color);
    expect(spans[1]!.color).toBe(spans[2]!.color);
    expect(findActiveChapter(spans, 150_000)?.title).toBe("上架平台对比");
  });

  it("prepends an intro segment when the first chapter starts late", () => {
    const spans = buildChapterTimeline([{ title: "核心内容", text: "正文", startMs: 45_000 }], 180_000, "开场");
    expect(spans).toHaveLength(2);
    expect(spans[0]).toMatchObject({ title: "开场", startMs: 0, endMs: 45_000, isIntro: true });
    expect(spans[1]).toMatchObject({ title: "核心内容", startMs: 45_000, endMs: 180_000 });
    expect(summarizeOneSentence("介绍软著和版号的申请流程。后面还详细对比了不同渠道的抽成比例。")).toBe(
      "介绍软著和版号的申请流程。",
    );
  });
});
