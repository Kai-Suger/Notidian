import { defineConfig } from "wxt";

export default defineConfig({
  modules: ["@wxt-dev/module-vue"],
  manifest: {
    name: "Notidian",
    default_locale: "zh_CN",
    description: "__MSG_extDescription__",
    action: {
      default_title: "Open Notidian",
      default_icon: {
        16: "icon-16.png",
        32: "icon-32.png",
        48: "icon-48.png",
        128: "icon-128.png",
      },
    },
    icons: {
      16: "icon-16.png",
      32: "icon-32.png",
      48: "icon-48.png",
      128: "icon-128.png",
    },
    minimum_chrome_version: "116",
    permissions: ["sidePanel", "storage", "tabs", "scripting"],
    host_permissions: [
      "https://www.youtube.com/*",
      "https://youtube.com/*",
      "https://m.youtube.com/*",
      "https://music.youtube.com/*",
      "https://www.youtube-nocookie.com/*",
      "https://api.supadata.ai/*",
      "https://www.bilibili.com/*",
      "https://api.bilibili.com/*",
      "https://player.bilibili.com/*",
      "https://*.hdslb.com/*",
      "https://mp.weixin.qq.com/*",
      "https://api.notion.com/*",
    ],
    optional_host_permissions: ["https://*/*", "http://localhost/*", "http://127.0.0.1/*"],
    commands: {
      _execute_action: {
        suggested_key: { default: "Alt+N", mac: "Alt+N" },
        description: "Open Notidian side panel",
      },
    },
  },
  vite: () => ({ build: { target: "chrome116" } }),
  zip: { name: "notidian-chrome" },
});
