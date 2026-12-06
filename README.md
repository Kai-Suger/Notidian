# Notidian

![Top Language](https://img.shields.io/github/languages/top/Kai-Suger/Notidian?color=3b82f6)
![Language Count](https://img.shields.io/github/languages/count/Kai-Suger/Notidian?color=64748b)
![Version](https://img.shields.io/badge/version-0.0.1-3b82f6)
![License](https://img.shields.io/github/license/Kai-Suger/Notidian?color=22c55e)

> Turn videos (YouTube, Bilibili) and articles into structured notes for Obsidian and Notion—with URL reading, transcripts, bilingual translation, AI overviews, and explanations. One-click sync. Bring your own keys.
>
> 将视频（YouTube、哔哩哔哩）与文章转化为适用于 Obsidian 和 Notion 的结构化笔记——支持链接直读、字幕提取、双语翻译、AI 概览与解析。一键同步，自带 API Key。

Chrome 扩展和 Obsidian 插件可以分别安装，笔记通过 Markdown 在两端交接，也可在 Obsidian 中预览如何把新资料补进已有主题。

## 安装

### Chrome

1. 在 Chrome 扩展程序页面 `chrome://extensions` 开启开发者模式。
2. 点击「加载已解压的扩展程序」，直接选择本仓库根目录 **`Notidian/`**（或 `dist/chrome/`）。使用 ZIP 安装时，解压 `dist/notidian-chrome-0.0.1.zip` 并选择解压后的文件夹。
3. 打开 YouTube、B 站或微信公众号资料，在 Chrome 工具栏点击 Notidian，或者打开扩展的独立阅读器并粘贴链接。
4. 在扩展设置中填写 Supadata API Key 用于 YouTube 原生字幕。使用翻译、概览、解释或润色时，填写 OpenAI 兼容服务的地址、模型名和 API Key，再保存并授权该服务地址。B 站字幕直接读取 B 站，部分视频需要浏览器已登录。
5. 点击侧栏顶部的「同步」可下载或复制 Markdown，也可发送到 Obsidian。同步至 Notion 前，在「设置 → 保存与同步」填写令牌和有写入权限的父页面。

Chrome 端提供原文、译文和双语视图，按字幕搜索，播放跟随和时间戳跳转，划线、批注、带时间戳的笔记、AI 概览、笔记历史和 Markdown 模板。播放页按 `N` 可为已读取字幕的资料快速记笔记。

### Obsidian

1. 解压 `dist/notidian-obsidian-0.0.1.zip`。将其中的 `notidian` 文件夹复制到目标笔记库的 `.obsidian/plugins/`。
2. 在 Obsidian 的社区插件设置中启用 Notidian。在插件设置中选择模型服务、模型和 API Key。
3. 打开从 Chrome 导入的资料笔记，从命令面板运行 **Notidian – 整理当前资料**。选择一篇已有主题笔记，生成并预览建议。点击「追加到笔记」后保存建议及来源链接。

Obsidian 会向配置的模型发送所选资料摘录和目标笔记的相关内容。可在插件设置中排除文件夹。模型 Key 由 Obsidian 的密钥管理保存。

#### 用独立测试库验证

1. 在 Obsidian 选择「将文件夹打开为库」，打开 `dist/obsidian-test-vault/`。该库已放入插件和测试笔记。
2. 打开「设置 → 第三方插件」，关闭此库的限制模式并启用 Notidian。在 Notidian 设置中填写模型服务地址和模型，并从密钥管理选择或创建 API Key。
3. 打开《资料 · Chrome 扩展能做什么》，按 `⌘P` 运行 **Notidian: 整理当前资料**，选择《主题 · Chrome 扩展开发》并生成建议。
4. 在预览里检查建议和时间戳引用。点「追加到笔记」，再打开主题笔记确认新增段落和来源链接。

测试库可以独立于 Chrome 使用。用自己的视频试完整链路时，在 Chrome 扩展设置中把 Obsidian 库名填为 `obsidian-test-vault`，然后从视频侧栏导出到该库。

## 备份和迁移

Chrome 设置中的备份可以导出资料、批注、划线、模板和偏好。恢复后按需填入 API Key 与令牌。导入同一份备份会按资料与批注 ID 合并。

导入器也能读取旧版的设置和高亮备份。旧版高亮备份未收录阅读器划线，只有包含 `ntd_reader_highlights` 的原始存储快照才能补齐那部分数据。导入后可在笔记历史核对数量和来源。

## 开发

使用 Node.js 22.12 或更新版本。先在本目录执行 `npm ci`，再运行以下命令。

| 命令 | 用途 |
| --- | --- |
| `npm run check` | 检查三份 TypeScript 工作区，并验证笔记、引用及迁移规则。 |
| `npm run build` | 构建 Chrome 与 Obsidian 客户端。 |
| `npm run package` | 生成两端 ZIP 和可直接加载的 `dist/chrome/`，需要系统安装 `zip`。 |
| `npm run prepare:obsidian-test` | 准备独立测试库和两篇示例笔记。 |

- [apps/chrome](apps/chrome) 使用 WXT 和 Vue 3，包含侧边栏、独立阅读器、网页注入脚本、设置和后台。
- [apps/obsidian](apps/obsidian) 使用 TypeScript、esbuild 和 Obsidian 插件 API，编译结果位于 `apps/obsidian/dist/notidian`。
- [packages/core](packages/core) 维护跨客户端的来源标识、时间戳、笔记格式和应用建议的规则。

Chrome 产物由 WXT 生成 Manifest V3 清单并同步到仓库根目录，可直接加载使用。Obsidian 插件清单位于 [apps/obsidian/manifest.json](apps/obsidian/manifest.json)。许可见 [LICENSE](LICENSE)。

## 致谢

本项目早期灵感与部分功能设计参考自 [zarazhangrui/youtube-digest](https://github.com/zarazhangrui/youtube-digest)（MIT License），现已基于全新架构重构，并扩展支持多平台视频、微信公众号文章以及 Obsidian / Notion 结构化笔记工作流。
