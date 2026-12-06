import { describe, expect, it } from "vitest";
import { configuredNotionParent } from "./ai";
import { legacyRecords } from "./legacy";
import { importPreferences, initialPreferences, publicPreferences } from "./storage";

describe("legacy migration & credential hygiene", () => {
  it("restores old part IDs, analysis, translations, properties, notes, annotations, highlights, and WeChat keys", () => {
    const id = "BV1234567890_p2";
    const input = {
      ["digest_" + id]: {
        videoTitle: "专题",
        channelName: "UP主",
        transcriptLanguage: "en",
        transcript: [{ start: 5, text: "Evidence line" }],
        analysis: {
          summary: "Overview text",
          chapters: [{ title: "Intro", summary: "Starts here", timestampSeconds: 5 }],
          keyQuotes: [{ quote: "Evidence line", timestampSeconds: 5 }],
        },
        paragraphCache: { "Evidence line": "证据行" },
      },
      ntd_property_overrides: {
        [id]: { description: "自定义说明", tags: ["架构", "笔记"] },
      },
      ntd_notes: [{ id: "note_1", videoId: id + "_p1", text: "旧笔记", timestampSeconds: 5 }],
      ntd_annotations: { [id]: [{ start: 5, text: "旧批注" }] },
      ntd_reader_highlights: {
        [id]: [{ seconds: 5, text: "Evidence line" }],
        "__biz=MzA1==&mid=100&idx=1": [{ text: "微信划线" }],
      },
    };
    const result = legacyRecords(input);
    expect(result).toHaveLength(2);
    const bili = result.find((r) => r.id === "bilibili:BV1234567890:p2")!;
    expect(bili.annotations.map((note) => note.kind)).toEqual(["note", "annotation", "highlight"]);
    expect(bili.annotations.every((note) => note.segmentId === "t:5000:0")).toBe(true);
    expect(bili.overview?.chapters[0]?.title).toBe("Intro");
    expect(bili.translations.zh?.["t:5000:0"]).toBe("证据行");
    expect(bili.properties?.description).toBe("自定义说明");
    expect(bili.properties?.tags).toEqual(["架构", "笔记"]);

    const wx = result.find((r) => r.capture.source.kind === "wechat")!;
    expect(wx.annotations[0]?.startMs).toBeUndefined();
    expect(wx.annotations[0]?.text).toBe("微信划线");
    expect(legacyRecords(input)).toEqual(result);
  });

  it("strips all secrets in publicPreferences and migrates legacy Notidian settings safely", () => {
    const withSecrets = {
      ...structuredClone(initialPreferences),
      supadataKey: "sd_secret_123",
      notionToken: "ntn_secret_456",
      providers: [
        { id: "deepseek", name: "DeepSeek", endpoint: "https://api.deepseek.com", model: "deepseek-v4-flash", apiKey: "sk-secret-789" },
      ],
    };
    const exported = JSON.stringify(publicPreferences(withSecrets));
    expect(exported).not.toContain("sd_secret_123");
    expect(exported).not.toContain("ntn_secret_456");
    expect(exported).not.toContain("sk-secret-789");

    const imported = importPreferences(
      {
        aiApiKey: "sk-leaked-legacy",
        sync: { obsidianVault: "MyVault/Learning/Videos", obsidianSilent: true, defaultTarget: "obsidian" },
        reader: { theme: "violet", fontFamily: "serif", fontSize: 18, color: "#7e33d9" },
        promptOverrides: { "analysis.md#System prompt": "Custom overview prompt" },
      },
      initialPreferences,
    );
    expect(imported.obsidianVault).toBe("MyVault");
    expect(imported.obsidianFolder).toBe("Learning/Videos");
    expect(imported.obsidianSilent).toBe(true);
    expect(imported.defaultSyncTarget).toBe("obsidian");
    expect(imported.readerTheme).toBe("violet");
    expect(imported.fontFamily).toBe("serif");
    expect(imported.fontSize).toBe(18);
    expect(imported.promptOverrides.overview).toBe("Custom overview prompt");
    expect(imported.providers.every((p) => p.apiKey === "")).toBe(true);
  });

  it("parses Notion parent URLs with trailing slashes and formats UUIDs", () => {
    const id = "1234567890abcdef1234567890abcdef";
    expect(configuredNotionParent("https://www.notion.so/My-Page-" + id + "/")).toBe(
      "12345678-90ab-cdef-1234-567890abcdef",
    );
    expect(() => configuredNotionParent("https://not a valid url")).toThrow();
  });
});
