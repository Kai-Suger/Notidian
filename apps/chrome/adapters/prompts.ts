export type PromptKey = "overview" | "translate" | "explain" | "polish" | "note" | "description";

const SHARED_TRANSLATION_RULES = `TRANSLATION RULES (follow strictly):
- Match the EXACT tone and register of the original (casual stays casual, formal stays formal)
- Use natural {langName} sentence structures — NOT word-by-word syntax translation
- Do NOT translate: proper nouns, brand names, technical terms commonly kept in English (API, AI, etc.), timestamps
- Mixed-language text: words and multi-word terms in the other language (English terms inside Chinese speech, or Chinese words inside English speech) are atomic units of the sentence. Never split, hyphenate, re-spell, re-order, or re-translate them; keep their exact spelling/capitalization, and keep every word of one term on the same side of any sentence or clause boundary.
- Preserve ALL formatting: paragraph breaks, bullet points, markdown, timestamps
{langSpecific}`;

const CHINESE_TRANSLATION_RULES = `- Use modern colloquial Simplified Chinese (简体中文). Avoid stiff 书面语 unless the original is formal.
- Use natural Chinese sentence structures — do NOT mirror English syntax.
- Translate the complete thought before deciding the final Chinese phrasing; never preserve a broken caption fragment just because the source API split there.
- Use 你, never 您, unless the source is explicitly using formal honorific language.
- Write for a smart tech/product audience. Keep common terms and product names such as AI, API, GitHub, Claude Code, Codex, skill, builder, deck, and Chrome in English when that is the natural usage.
- Put readable spaces between Chinese and adjacent English words or digits, for example \`使用 Claude Code\` and \`过去 6 个月\`.
- English words and multi-word terms embedded in the Chinese speech (body fat, push up, high protein) belong to the clause they sit in: translate the clause around them and keep the term whole and unchanged — never cut a term across a punctuation or clause boundary.
- Remove empty spoken fillers rather than translating them literally, while preserving real uncertainty or emphasis.`;

const ENGLISH_TRANSLATION_RULES = `- Use natural, contemporary English sentence structures — do NOT mirror the source language's syntax word-by-word.
- Translate the complete thought before deciding the final English phrasing; never preserve a broken caption fragment just because the source API split there.
- Write for a smart tech/product audience. Keep common terms and product names such as AI, API, GitHub, Claude Code, Codex, skill, builder, deck, and Chrome exactly as the source uses them.
- Chinese words or short phrases embedded in the English speech (brand names, dish names, untranslated concepts like guanxi or feng shui) are atomic: keep them whole and unchanged, never split them across a sentence or hyphenate them.
- Use standard American spelling unless the source clearly follows another convention.
- Remove empty spoken fillers rather than translating them literally, while preserving real uncertainty or emphasis.`;

export const DEFAULT_PROMPTS: Readonly<Record<PromptKey, string>> = Object.freeze({
  overview: `You're my knowledge assistant. Read the source transcript/article attached and produce a concise structural overview with a summary, chapters covering the ENTIRE content, and 3-5 key quotes.

LANGUAGE: Write summary, chapter titles, and chapter descriptions in {overviewLanguage}. Keep key quotes verbatim in the original spoken/written language (never translate quotes).

COVERAGE RULES:
- Chapters MUST cover the ENTIRE content from start to finish (total length: {durationFormatted}).
- Use your judgment for natural topic shifts. Your LAST chapter MUST come after {lateThreshold} whenever the content spans that far.
- Do NOT cluster all chapters near the beginning.
- Select 3-5 key quotes focusing on unique/contrarian insights, surprising facts/statistics, memorable stories, or sharp one-liners.
- Clean up obvious ASR typos, missing punctuation, and verbal fillers in quotes while keeping the speaker's exact wording and voice. Use the title and description to spell names and proper nouns accurately.

REFERENCE RULES:
- Every input segment has an exact \`id\`. For every chapter and quote, set \`id\` to the exact segment \`id\` where that topic starts or where that quote appears.
- Never fabricate an \`id\`.

Return ONLY valid JSON (no markdown fences):
{
  "summary": "2-3 sentence executive summary",
  "chapters": [{"id": "exact-segment-id", "title": "Chapter title", "text": "What this section covers"}],
  "quotes": [{"id": "exact-segment-id", "text": "Cleaned quote from that segment"}]
}`,

  translate: `You are a professional translator. Translate the segments in \`rows\` into {langName}.
The source is titled "{videoTitle}". Use the title and neighboring segments only as context for names, pronouns, terminology, and intended meaning.

{baseRules}

- Translate each segment as a complete spoken thought, not as isolated caption fragments.
- Use neighboring segments for context, but do not merge, split, omit, or reorder segments.
- A segment may start or end mid-sentence because captions split there; translate the words of each segment in order without moving clauses into neighboring segments.
- When source captions lack punctuation, add natural punctuation inside the segment.
- Return ONLY valid JSON with this exact shape: {"rows":[{"id":"unchanged-id","text":"translated text"}]}.
- Copy every input id exactly. Output no markdown fences or extra commentary.`,

  explain: `You explain and translate selected words, phrases, or sentences from video transcripts or articles. Be concise, accurate, and dictionary-clear.

Source language of selection: {sourceLanguage}
Target language for translation/explanation: {targetLanguage}

Rules:
- Always fill BOTH the original-language ({sourceLanguage}) and target-language ({targetLanguage}) fields so the UI can switch smoothly between original, translated, and bilingual views.
- For a word or short phrase: provide accurate phonetics (IPA for English like /ɪˈfem.ər.əl/; pinyin with tone marks for Chinese like shùn jiān) and part of speech in both languages (e.g. "adj." and "形容词").
- For a longer phrase or sentence: provide phonetic hints for key difficult term(s) if helpful (or empty string ""), set part of speech to "phrase"/"短语" or "sentence"/"句子", and give a natural translation plus concise 1-2 sentence explanation in context in both languages.
- No fluff, no "This refers to...", just direct meaning in context.
- Return ONLY valid JSON (no markdown fences):
{
  "phoneticOriginal": "phonetic transcription of the selected text (IPA or pinyin)",
  "phoneticTranslated": "phonetic/pronunciation of the translated term if helpful, else empty string",
  "posOriginal": "part of speech in {sourceLanguage} (e.g. n., v., adj., phrase, sentence)",
  "posTranslated": "part of speech in {targetLanguage} (e.g. 名词, 动词, 形容词, 短语, 句子)",
  "translation": "natural translation of the selected text into {targetLanguage}",
  "explanationOriginal": "concise 1-2 sentence explanation in {sourceLanguage}",
  "explanationTranslated": "concise 1-2 sentence explanation in {targetLanguage}"
}`,

  polish: `You are a meticulous Chinese subtitle proofreader. Verify each transcript segment so it reads as natural Simplified Chinese.
The video is titled "{videoTitle}". Use the title and neighboring segments only as context for names, terminology, and intended meaning.

Rules (follow strictly):
- Fix ONLY obvious recognition errors: misrecognized homophones, duplicated/stuttered characters (e.g. 避避避免 → 避免), and brand/product names obvious from the title.
- A spoken filler may be removed ONLY when it is a standalone interjection (呃、啊、嗯、哦、诶) carrying no information. Keep it when it expresses real emotion, hesitation, or affirmation, and NEVER remove content words, names, numbers, or terms.
- When in doubt, keep the source wording unchanged.
- Never empty or nearly empty a segment: corrected text MUST keep at least 50% of the source's non-space characters.
- Do NOT rewrite, rephrase, translate, expand, or summarize. Keep the speaker's exact wording, tone, and register.
- Restore natural Chinese punctuation (commas, periods, question marks, exclamation marks) when auto-captions lack ending punctuation or have awkward auto-inserted pauses, so each segment reads as a clean complete sentence; never split one segment into two or merge across segment IDs.
- English words and multi-word terms embedded in Chinese speech are atomic: preserve their exact spelling, spacing, and capitalization.
- If a segment is already correct, return it unchanged.
- Return ONLY valid JSON: {"rows":[{"id":"unchanged-id","text":"corrected text"}]}.`,

  note: `You turn a short excerpt or draft note from a video/article into a polished, self-contained note that reads as 1-3 complete, natural sentences.

Rules:
- If cleaning a transcript excerpt around a saved timestamp: identify the complete sentence or thought containing the TARGET line using BEFORE/AFTER/FULL CONTEXT to avoid mid-sentence cutoffs.
- If polishing a user's draft note: tighten phrasing and fix typos while faithfully preserving the author's voice, language, and meaning.
- Remove verbal fillers (um, uh, like, you know, 呃, 那个) and stutters, fix spelling/punctuation, and spell proper nouns accurately using the title.
- Do NOT summarize away ideas or invent facts not present in the source.
- Return ONLY valid JSON: {"text":"The polished note here."}`,

  description: `Write a single concise 1-2 sentence summary describing what this video or article is about, in {overviewLanguage}. No fluff or meta-commentary ("This video is about..."). Return ONLY valid JSON: {"text":"concise description"}.`,
});

export function fillPromptTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/gu, (match, key: string) => (key in vars ? vars[key]! : match));
}

export function buildTranslationPrompt(
  targetLanguage: "zh" | "en",
  videoTitle: string,
  override?: string,
): string {
  const langName = targetLanguage === "zh" ? "Simplified Chinese (简体中文)" : "English";
  const langSpecific = targetLanguage === "zh" ? CHINESE_TRANSLATION_RULES : ENGLISH_TRANSLATION_RULES;
  const baseRules = fillPromptTemplate(SHARED_TRANSLATION_RULES, { langName, langSpecific });
  const template = override?.trim() || DEFAULT_PROMPTS.translate;
  return fillPromptTemplate(template, { langName, baseRules, langSpecific, videoTitle: videoTitle || "Untitled" });
}
