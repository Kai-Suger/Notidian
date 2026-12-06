import { describe, expect, it } from "vitest";
import type { Capture } from "@notidian/core";
import {
  classifyTextScript,
  isAllowedYouTubeCapture,
  isAllowedYouTubeLangCode,
  pickBestLangFromList,
  pickBestTrackLang,
  resolveYouTubeTargetLanguage,
  validateYouTubeTranscript,
} from "./youtube-lang";

describe("YouTube strict EN/ZH caption policy", () => {
  it("never picks Arabic even when ar is the first available track", () => {
    const snapshot = {
      langs: ["ar", "de", "en", "es", "fr"],
      tracks: [
        { languageCode: "ar" },
        { languageCode: "de" },
        { languageCode: "en" },
        { languageCode: "es" },
      ],
      original: "",
      title: "How Transformers Work",
    };
    expect(resolveYouTubeTargetLanguage(snapshot)).toEqual({ target: "en", narrationCertain: true });
    expect(pickBestTrackLang(snapshot.tracks, "en")).toBe("en");
    expect(pickBestLangFromList(["ar", "fr", "en-US", "es"], "en")).toBe("en-US");
  });

  it("keeps English for English-narration videos even when YouTube UI translates the title into Chinese", () => {
    const snapshot = {
      langs: ["ar", "en", "zh-Hans"],
      tracks: [
        { languageCode: "ar" },
        { languageCode: "en", kind: "asr", vssId: "a.en" },
        { languageCode: "zh-Hans" },
      ],
      asrLang: "en",
      original: "en",
      title: "人工智能是如何改变世界的",
    };
    expect(resolveYouTubeTargetLanguage(snapshot)).toEqual({ target: "en", narrationCertain: true });
    expect(pickBestTrackLang(snapshot.tracks, "en")).toBe("en");
  });

  it("selects Chinese when video narration is Chinese (ASR, audio track, or Chinese-only tracks)", () => {
    const asrZh = {
      langs: ["ar", "en", "zh-Hans"],
      tracks: [
        { languageCode: "ar" },
        { languageCode: "en" },
        { languageCode: "zh-Hans", kind: "asr", vssId: "a.zh-Hans" },
      ],
      asrLang: "zh-Hans",
      original: "zh-Hans",
      title: "深度解析大模型推理优化",
    };
    expect(resolveYouTubeTargetLanguage(asrZh)).toEqual({ target: "zh", narrationCertain: true });
    expect(pickBestTrackLang(asrZh.tracks, "zh")).toBe("zh-Hans");

    const audioZh = {
      langs: ["en", "zh-TW"],
      tracks: [{ languageCode: "en" }, { languageCode: "zh-TW" }],
      audioLang: "zh-CN",
      original: "zh-CN",
    };
    expect(resolveYouTubeTargetLanguage(audioZh)).toEqual({ target: "zh", narrationCertain: true });
    expect(pickBestTrackLang(audioZh.tracks, "zh")).toBe("zh-TW");
  });

  it("forces English target when narration is a third language such as Arabic, Japanese, or Spanish", () => {
    for (const foreign of ["ar", "ja", "ko", "es", "fr", "ru"]) {
      const snapshot = {
        langs: [foreign, "en"],
        tracks: [{ languageCode: foreign, kind: "asr", vssId: "a." + foreign }, { languageCode: "en" }],
        asrLang: foreign,
        original: foreign,
      };
      expect(resolveYouTubeTargetLanguage(snapshot)).toEqual({ target: "en", narrationCertain: true });
    }
  });

  it("rejects Arabic and other forbidden scripts even if the API mislabels lang as en", () => {
    const arabicEntries = [
      { text: "مرحبا بكم في هذا الفيديو الجديد حول الذكاء الاصطناعي" },
      { text: "سنتحدث اليوم عن كيفية بناء التطبيقات الحديثة" },
    ];
    expect(classifyTextScript(arabicEntries)).toBe("forbidden");
    expect(validateYouTubeTranscript("ar", arabicEntries, "en").ok).toBe(false);
    expect(validateYouTubeTranscript("en", arabicEntries, "en").ok).toBe(false);

    const japaneseEntries = [{ text: "こんにちは、今日はAIについて話します。" }];
    expect(validateYouTubeTranscript("en", japaneseEntries, "en").ok).toBe(false);

    const spanishEntries = [{ text: "Hola amigos, bienvenidos a este nuevo video sobre tecnología." }];
    expect(validateYouTubeTranscript("es", spanishEntries, "en").ok).toBe(false);
    expect(isAllowedYouTubeLangCode("ar")).toBe(false);
    expect(isAllowedYouTubeLangCode("es")).toBe(false);
    expect(isAllowedYouTubeLangCode("en-US")).toBe(true);
    expect(isAllowedYouTubeLangCode("zh-Hans")).toBe(true);
  });

  it("accepts clean English (including occasional math symbols) and Chinese with tech terms", () => {
    const enEntries = [
      { text: "Today we examine the value of π and how gradient descent works in neural networks." },
      { text: "Let's walk through the architecture step by step." },
    ];
    expect(validateYouTubeTranscript("en", enEntries, "en")).toEqual({ ok: true, lang: "en" });

    const zhEntries = [
      { text: "今天我们来聊一下如何使用 Claude Code 和 API 来提升开发效率。" },
      { text: "整个架构非常清晰，适合快速上手。" },
    ];
    expect(validateYouTubeTranscript("zh-Hans", zhEntries, "zh")).toEqual({ ok: true, lang: "zh" });
  });

  it("invalidates stale cached YouTube captures with Arabic or non-en/zh captions", () => {
    const baseSource = {
      kind: "youtube" as const,
      id: "youtube:EXAMPLE0001",
      url: "https://www.youtube.com/watch?v=EXAMPLE0001",
      videoId: "EXAMPLE0001",
    };
    const badArabicCapture: Capture = {
      source: baseSource,
      title: "Test",
      author: "Author",
      language: "ar",
      segments: [{ id: "t:0:0", text: "مرحبا بكم في هذا الفيديو" }],
    };
    const mislabeledArabicCapture: Capture = {
      ...badArabicCapture,
      language: "en",
    };
    const goodEnglishCapture: Capture = {
      ...badArabicCapture,
      language: "en",
      segments: [{ id: "t:0:0", text: "Welcome to this video about software engineering." }],
    };
    const goodChineseCapture: Capture = {
      ...badArabicCapture,
      language: "zh",
      segments: [{ id: "t:0:0", text: "欢迎来到本期关于软件工程的视频。" }],
    };

    expect(isAllowedYouTubeCapture(badArabicCapture)).toBe(false);
    expect(isAllowedYouTubeCapture(mislabeledArabicCapture)).toBe(false);
    expect(isAllowedYouTubeCapture(goodEnglishCapture)).toBe(true);
    expect(isAllowedYouTubeCapture(goodChineseCapture)).toBe(true);
  });
});
