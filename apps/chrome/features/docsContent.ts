export interface DocPage {
  id: "overview" | "quickstart" | "models" | "video";
  title: { zh: string; en: string };
  content: { zh: string; en: string };
}

export const DOC_PAGES: readonly DocPage[] = Object.freeze([
  {
    id: "overview",
    title: { zh: "产品介绍", en: "Product overview" },
    content: {
      zh: `## Notidian 是什么

将视频（YouTube、哔哩哔哩）与文章转化为适用于 Obsidian 和 Notion 的结构化笔记——支持链接直读、字幕提取、双语翻译、AI 概览与解析。一键同步，自带 API Key。

Notidian 由 Chrome 扩展与 Obsidian 插件组成。在 YouTube、Bilibili 播放页及微信公众号文章页，它提供 AI 侧边栏与独立阅读器：实时双语字幕、视频概览、划词解释，以及带时间戳的笔记、划线与批注。观看或阅读结束后，一键同步结构化 Markdown 笔记到 Obsidian 或 Notion，并可在 Obsidian 中由 AI 辅助将新资料并入已有主题笔记。

## 适合谁使用

- 语言学习者：跟随播放的译文、生词划词解释与语音朗读，每个句子都能精准定位回原视频。
- 课程与讲座记录者：AI 总结生成章节概览，重要段落高亮，笔记按时间戳归档。
- 研究与访谈整理者：完整时间戳字幕随笔记一起导出，方便回溯、核对与引用。
- 知识库与双端整理用户：视频与公众号文章变成带 \`source_id\` 的标准 Markdown 笔记，在 Obsidian 中一键比对并追加到主题笔记。

## 工作方式

所有 AI 请求均使用你自己的 API Key，从浏览器或 Obsidian 直达模型平台，不经过任何中间服务器；设置、字幕缓存与笔记保存在本机存储中，凭据与导出备份严格隔离，数据完全留在你自己的空间里。`,
      en: `## What Notidian is

Turn videos (YouTube, Bilibili) and articles into structured notes for Obsidian and Notion—with URL reading, transcripts, bilingual translation, AI overviews, and explanations. One-click sync. Bring your own keys.

Notidian pairs a Chrome extension with an Obsidian plugin. On YouTube, Bilibili, and WeChat article pages it provides a side panel and full-page reader with URL reading, bilingual transcripts, AI overviews, selection explanations, highlights, and timestamped notes. One click syncs structured Markdown to Obsidian or Notion, where the Obsidian plugin helps merge new findings into your existing topic notes.

## Who it is for

- Language learners: follow-along translations, instant selection explanations with read-aloud, and every sentence linked back to the video.
- Course and lecture note-takers: AI-generated chapter overviews, highlighted passages, and notes filed by timestamp.
- Researchers and interviewers: full timestamped transcripts travel with the note for accurate citation.
- Knowledge-base builders: videos and articles become portable Markdown notes with canonical \`source_id\` metadata ready for Obsidian topic synthesis.

## How it works

Every AI request uses your own API key and goes straight from Chrome or Obsidian to the model provider with no intermediary server. Settings, caches, and notes live locally on your device, and credentials are never included in exported backups.`,
    },
  },
  {
    id: "quickstart",
    title: { zh: "快速开始", en: "Quick start" },
    content: {
      zh: `## 1. 配置模型

打开「API 服务」页，在模型分组中点击服务商预设（如 DeepSeek、OpenAI、Anthropic 或本地 Ollama），填入 API Key 与模型名，点击「测试连接」并授权接口域名，设为默认模型。概览、翻译、划词解释和笔记润色都会使用这个默认模型（也可以按功能单独指定模型）。

## 2. 配置字幕源（可选，YouTube 需要）

在「API 服务 → 字幕来源」填入 Supadata API Key，用于获取带时间戳的 YouTube 原生字幕；Bilibili 视频字幕由浏览器登录态直连获取，微信公众号文章直接解析，均无需 Supadata Key。

## 3. 选择保存目标

在「保存与同步」配置 Obsidian 库名 / 文件夹或 Notion 令牌与父页面，并可指定默认同步目标。

## 找到你的 Obsidian 仓库名

- 格式：在「Obsidian 库名」只填写仓库本身的名称（以 Obsidian 左下角「仓库切换器」显示的名称为准），在「Obsidian 文件夹」填写库内相对子路径（例如 \`Learning/Videos\`）；留空库名则保存到当前打开的仓库。
- 常见错误：不要把访达 / 资源管理器里的本机绝对路径（如 \`/Users/yourname/MyVault\`）填进库名——Obsidian URI 无法用绝对路径定位仓库，插件会拦截并提示修正。
- 同步通过本机 Obsidian 应用完成，请确保 Obsidian 已安装并运行。

## 生成并导入 Notion 令牌，并把页面连接到集成

1. 打开 Notion 集成管理页 [notion.so/profile/integrations](https://www.notion.so/profile/integrations) 并登录。
2. 点 **New integration**（新建集成），命名如 \`Notidian\`，选择工作区后提交。
3. 在集成详情页复制以 \`ntn_\` 开头的 Internal Secret，粘贴到「保存与同步 → Notion 令牌」（仅保存在本设备）。
4. 复制目标 Notion 页面的链接，粘贴到「Notion 父页面」。
5. **关键一步**——把目标页面连接到集成（否则会报找不到页面）：打开目标 Notion 页面 → 点右上角 \`···\` → 底部「Connections / 集成」→ 添加你刚创建的集成。
6. 回到插件点「测试 Notion 连接」，通过后即可同步。`,
      en: `## 1. Configure a model

Open **API services**, pick a provider preset (DeepSeek, OpenAI, Anthropic, or local Ollama), enter your API key and model name, click **Test connection** to grant host permission, and set it as default. Overviews, translations, selection explanations, and note polishing all use this default model (or per-feature overrides).

## 2. Configure the transcript source (optional, needed for YouTube)

Under **API services → Caption source**, paste your Supadata API key to fetch native timestamped YouTube captions. Bilibili captions are read directly via your browser session and WeChat articles are parsed directly.

## 3. Choose a save target

Under **Save and sync**, enter your Obsidian vault & folder or Notion token & parent page, and choose your preferred default sync behavior.

## Finding your Obsidian vault name

- Enter only the **vault name** shown in Obsidian's bottom-left vault switcher (never an absolute filesystem path like \`/Users/you/MyVault\`), and put any subfolder path (e.g. \`Learning/Videos\`) in the folder field. Leave vault blank to use the currently open vault.
- Syncing uses the local \`obsidian://\` protocol, so keep Obsidian installed and running.

## Connecting Notion

1. Open [notion.so/profile/integrations](https://www.notion.so/profile/integrations) and create a new internal integration (e.g. \`Notidian\`).
2. Copy the \`ntn_…\` Internal Secret into **Save and sync → Notion token** (stored locally only).
3. Paste your target parent page link into **Notion parent page**.
4. **Important**: open that target page in Notion → click \`···\` (top-right) → **Connections** → attach your integration so it has write access.
5. Click **Test Notion connection** in Settings to verify before syncing.`,
    },
  },
  {
    id: "models",
    title: { zh: "模型配置", en: "Model configuration" },
    content: {
      zh: `## 申请各平台的 API Key

Notidian 支持所有 OpenAI 兼容的对话 API。在各平台控制台申请 Key 后，到「API 服务」点击对应预设并填入即可。

- **Supadata（YouTube 字幕源）**：在 [dash.supadata.ai](https://dash.supadata.ai/auth/sign-up) 注册，新手引导会自动生成 Key，填入「字幕来源」。
- **DeepSeek（默认推荐）**：[platform.deepseek.com/api_keys](https://platform.deepseek.com/api_keys) 创建 Key，默认使用非思考模式（\`deepseek-v4-flash\`）。
- **OpenAI**：[platform.openai.com/api-keys](https://platform.openai.com/api-keys) 创建 Key。
- **Anthropic（Claude）**：[console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys) 创建 Key。
- **Google Gemini**：[aistudio.google.com/apikey](https://aistudio.google.com/apikey) 创建 Key。
- **Kimi（Moonshot AI）**：[platform.moonshot.cn/console/api-keys](https://platform.moonshot.cn/console/api-keys)。
- **MiniMax**：[www.minimax.io/platform](https://www.minimax.io/platform)。
- **xAI（Grok）**：[console.x.ai](https://console.x.ai/)。
- **Zai（GLM）**：[z.ai/manage-apikey/apikey-list](https://z.ai/manage-apikey/apikey-list)。
- **OpenRouter**：[openrouter.ai/settings/keys](https://openrouter.ai/settings/keys)。
- **Ollama（本地模型）**：无需 Key，接口地址填 \`http://localhost:11434/v1\`。
- **Custom**：任何 OpenAI 兼容端点，填写 HTTPS 地址与模型名，保存或测试时 Chrome 会弹出该域名的按需授权确认。

## 安全与权限

所有自定义模型域名均通过 Chrome \`optional_host_permissions\` 按需授权；导出备份时会自动剥离所有 API Key 与 Notion 令牌。`,
      en: `## Requesting API keys

Notidian works with any OpenAI-compatible chat completions API. Obtain a key from your preferred platform and add it from the presets in **API services**.

- **Supadata (YouTube captions)**: sign up at [dash.supadata.ai](https://dash.supadata.ai/auth/sign-up); your key is generated during onboarding.
- **DeepSeek (default)**: [platform.deepseek.com/api_keys](https://platform.deepseek.com/api_keys) (non-thinking mode enabled automatically for \`deepseek-v4-flash\`).
- **OpenAI**: [platform.openai.com/api-keys](https://platform.openai.com/api-keys).
- **Anthropic (Claude)**: [console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys).
- **Google Gemini**: [aistudio.google.com/apikey](https://aistudio.google.com/apikey).
- **Kimi (Moonshot AI)**: [platform.moonshot.cn/console/api-keys](https://platform.moonshot.cn/console/api-keys).
- **MiniMax**: [www.minimax.io/platform](https://www.minimax.io/platform).
- **xAI (Grok)**: [console.x.ai](https://console.x.ai/).
- **Zai (GLM)**: [z.ai/manage-apikey/apikey-list](https://z.ai/manage-apikey/apikey-list).
- **OpenRouter**: [openrouter.ai/settings/keys](https://openrouter.ai/settings/keys).
- **Ollama (local)**: no key required; Base URL \`http://localhost:11434/v1\`.
- **Custom**: any OpenAI-compatible HTTPS or localhost endpoint; Chrome prompts for host permission on save/test.

## Security & permissions

Custom model origins are requested on demand via Chrome \`optional_host_permissions\`. Exported backups always strip all API keys and Notion tokens.`,
    },
  },
  {
    id: "video",
    title: { zh: "视频与双端指南", en: "Video & Obsidian guide" },
    content: {
      zh: `## 侧边栏（播放页伴看）

- **打开方式**：在 YouTube / Bilibili 播放页或微信公众号文章页点击注入的「摘要」按钮、工具栏图标，或按 \`Alt+N\`。
- **双语字幕与跟随**：顶部切换「原文 / 译文 / 双语」；底部悬浮「跟随播放」胶囊按钮自动跟随并高亮当前句，手动滚动时自动暂停跟随。
- **AI 概览与划词讲解**：切到「概览」自动生成摘要、章节与重点引用；选中字幕文字可划线、批注、记笔记或调用 AI 讲解并朗读。
- **快速记笔记**：在播放页按 \`N\` 或点击播放器右上角「记笔记」悬浮按钮，自动回溯 3 秒抓取上下文并用 AI 清洗成完整句子，保存前可直接补充批注。

## 独立阅读器（沉浸精读）

- 从侧边栏右上角点击「阅读器」图标，当前标签页原地切换为全宽阅读器并自动收起侧边栏（按浏览器后退即可回到原视频页）。
- 阅读器支持顶部 \`Aa\` 实时调整字号、行高、字体和 9 套阅读主题，以及一划即高亮的「划线模式」。

## 同步与 Obsidian 主题整理

- 点击「同步」可将概览、重点引用、笔记批注与内联高亮字幕按模板导出到 Obsidian、Notion、本地 Markdown 或剪贴板。
- 在 Obsidian 中打开导入的资料笔记，运行命令 **Notidian：整理当前资料**：插件会按标题、别名、标签与双链推荐相关主题笔记，由你勾选摘录并生成可追溯时间戳引用的补充建议，预览编辑后通过 \`Vault.process\` 安全追加并自动去重。`,
      en: `## Side panel (watch pages)

- **Open**: click the injected Summary button on YouTube, Bilibili, or WeChat pages, click the toolbar icon, or press \`Alt+N\`.
- **Bilingual captions & follow**: switch between Original / Translation / Bilingual; the floating **Follow playback** pill keeps the current line in view and auto-pauses when you scroll manually.
- **AI overview & selection explain**: open **Overview** to generate summary, chapters, and key quotes; select text to highlight, annotate, save as note, or explain with TTS read-aloud.
- **Quick notes**: press \`N\` on the video page (or click the player overlay Note button) to capture 3 seconds back, clean the spoken sentence with AI, and optionally add a comment.

## Standalone Reader (immersive reading)

- Click the **Reader** icon in the side panel to navigate the current tab in-place to the full-width reader while automatically closing the side panel (use browser Back to return to the video).
- Use the top \`Aa\` popover to adjust font size, line height, font family, and 9 color themes live, or arm **Highlighter mode** to mark text with a single drag.

## Sync & Obsidian topic organization

- Click **Sync** to export overview, key quotes, notes, annotations, and inline-highlighted transcripts via your Markdown template to Obsidian, Notion, file download, or clipboard.
- In Obsidian, open any imported source note and run **Notidian: Organize active source** to rank related topic notes by title, aliases, tags, and links, pick excerpts, edit the grounded AI suggestion with clickable source/timestamp citations, and safely append with deduplication.`,
    },
  },
]);
