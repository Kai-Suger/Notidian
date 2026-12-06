import { createApp } from "vue";
import Workspace from "../../features/Workspace.vue";
import "../../features/theme.css";

function connectPanelLifecycle() {
  let closing = false;
  let port: chrome.runtime.Port | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;

  const openPort = () => {
    if (closing) return;
    try {
      port = chrome.runtime.connect({ name: "notidian-sidepanel" });
      void chrome.tabs
        .query({ active: true, currentWindow: true })
        .then(([tab]) => {
          if (tab?.windowId !== undefined) {
            port?.postMessage({ kind: "panel-window", windowId: tab.windowId });
          }
        })
        .catch(() => undefined);
      port.onDisconnect.addListener(() => {
        port = null;
        if (!closing) {
          clearTimeout(reconnectTimer);
          reconnectTimer = setTimeout(openPort, 300);
        }
      });
    } catch {
      /* Extension context invalidated */
    }
  };

  const cleanup = () => {
    closing = true;
    clearTimeout(reconnectTimer);
    try {
      port?.disconnect();
    } catch {
      /* ignore */
    }
    port = null;
  };

  window.addEventListener("pagehide", cleanup);
  window.addEventListener("beforeunload", cleanup);
  openPort();
}

connectPanelLifecycle();
createApp(Workspace, { surface: "sidepanel" }).mount("#app");
