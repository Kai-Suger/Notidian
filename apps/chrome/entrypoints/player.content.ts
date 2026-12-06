import "./player-button.css";
import { defineContentScript } from "wxt/utils/define-content-script";
import { formatTime, parseSource } from "@notidian/core/source";
import type { DraftNoteReply, FrameCaptureReply, PlayerCommand, Playing } from "../adapters/messages";
import { VideoChapterBar } from "../features/chapter-bar";

const NOTE_ICON_SVG =
  '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true">' +
  '<path d="M13.8 3.6a1.8 1.8 0 0 1 2.6 2.6L8.2 14.4 4.5 15.5l1.1-3.7 8.2-8.2Z" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
  "</svg>";

const DIGEST_ICON_SVG =
  '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true">' +
  '<path d="M3 5.5A1.5 1.5 0 0 1 4.5 4H8l1.6 1.8h5.9A1.5 1.5 0 0 1 17 7.3v7.2a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 14.5v-9Z" stroke="currentColor" stroke-width="1.5"/>' +
  '<path d="M10 8.2l.65 1.75 1.75.65-1.75.65-.65 1.75-.65-1.75-1.75-.65 1.75-.65.65-1.75Z" fill="currentColor"/>' +
  "</svg>";

function isZhPage(): boolean {
  const htmlLang = (document.documentElement.lang || "").toLowerCase();
  if (htmlLang.startsWith("zh")) return true;
  if (htmlLang.startsWith("en")) return false;
  return /^zh\b/iu.test(navigator.language);
}

function isVisibleHost(element: Element | null): element is HTMLElement {
  if (!(element instanceof HTMLElement)) return false;
  const style = getComputedStyle(element);
  if (style.display === "none" || style.visibility === "hidden") return false;
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

export default defineContentScript({
  cssInjectionMode: "manifest",
  matches: [
    "https://www.youtube.com/*",
    "https://m.youtube.com/*",
    "https://music.youtube.com/*",
    "https://www.bilibili.com/video/*",
    "https://www.bilibili.com/list/*",
    "https://mp.weixin.qq.com/s*",
  ],
  main(context) {
    function getUrl() {
      if (parseSource(location.href)) return location.href;
      if (location.hostname !== "www.bilibili.com" || !location.pathname.startsWith("/list/")) return "";
      const canonical = document.querySelector<HTMLMetaElement>('meta[property="og:url"]')?.content;
      return canonical && parseSource(canonical)?.kind === "bilibili" ? canonical : "";
    }

    const currentVideo = () =>
      document.querySelector<HTMLVideoElement>(
        location.hostname.endsWith("youtube.com")
          ? "#movie_player video.html5-main-video, #shorts-player video.html5-main-video, video.html5-main-video, video"
          : "#bilibili-player video, bwp-video video, video",
      );

    const text = (selector: string) => document.querySelector(selector)?.textContent?.trim() ?? "";

    const inspect = (): Playing => {
      const video = currentVideo();
      const url = getUrl();
      const kind = parseSource(url)?.kind;
      const title =
        (
          {
            bilibili: () => text("h1.video-title, h1"),
            youtube: () => text("ytd-watch-metadata h1, #title h1"),
            wechat: () => text("#activity-name"),
          }[kind ?? "youtube"]() || document.title
        );
      const author = {
        bilibili: () => text(".up-name, .up-info a"),
        youtube: () => text("ytd-watch-metadata #channel-name a, #owner #channel-name a, ytd-channel-name"),
        wechat: () => text("#js_name"),
      }[kind ?? "youtube"]();
      return {
        url,
        title,
        author,
        timeMs: video ? Math.round(video.currentTime * 1000) : 0,
        durationMs: video && Number.isFinite(video.duration) ? Math.round(video.duration * 1000) : 0,
        playing: video ? !video.paused : false,
      };
    };

    const chapterBar = new VideoChapterBar({
      getVideo: currentVideo,
      getUrl,
      isZh: isZhPage,
      openPanel: () => {
        void chrome.runtime.sendMessage({ kind: "open-panel" }).catch(() => undefined);
      },
    });

    async function captureVideoFrame(seekMs?: number): Promise<FrameCaptureReply> {
      const video = currentVideo();
      if (!video) return { error: "未找到正在播放的视频" };

      // Seek to target row timestamp when far away so the screenshot matches that subtitle moment
      if (typeof seekMs === "number" && Number.isFinite(seekMs) && Math.abs(video.currentTime * 1000 - seekMs) > 4_000) {
        await new Promise<void>((resolve) => {
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            video.removeEventListener("seeked", onSeeked);
            clearTimeout(timer);
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
          };
          const onSeeked = () => finish();
          const timer = setTimeout(finish, 1_400);
          video.addEventListener("seeked", onSeeked, { once: true });
          video.currentTime = Math.max(0, seekMs / 1000);
        });
      }

      const timeMs = Math.round(video.currentTime * 1000);
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (vw > 0 && vh > 0) {
        try {
          const maxW = 960;
          const scale = vw > maxW ? maxW / vw : 1;
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(vw * scale));
          canvas.height = Math.max(1, Math.round(vh * scale));
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL("image/jpeg", 0.84);
            if (dataUrl && dataUrl.startsWith("data:image/")) {
              return { dataUrl, timeMs };
            }
          }
        } catch {
          /* Cross-origin tainted video: fall back to tab capture crop rect */
        }
      }

      const rect = video.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        return {
          fallbackRect: {
            x: rect.left,
            y: rect.top,
            width: rect.width,
            height: rect.height,
            dpr: window.devicePixelRatio || 1,
          },
          timeMs,
        };
      }
      return { error: "视频画面尚未加载完成，请稍后重试" };
    }

    let panelActive = false;
    let appliedLayoutKey = "";
    let layoutResizeTimer: ReturnType<typeof setTimeout> | undefined;

    function resolveVideoSite(explicitKind?: "youtube" | "bilibili" | "wechat"): "youtube" | "bilibili" | null {
      const kind = explicitKind ?? parseSource(getUrl())?.kind;
      if (kind === "youtube") {
        return location.pathname.startsWith("/shorts/") ? null : "youtube";
      }
      if (kind === "bilibili") return "bilibili";
      if (
        location.hostname === "www.bilibili.com" &&
        (location.pathname.startsWith("/video/") || location.pathname.startsWith("/list/"))
      ) {
        return "bilibili";
      }
      return null;
    }

    function applyPanelLayout(explicitKind?: "youtube" | "bilibili" | "wechat") {
      const site = panelActive ? resolveVideoSite(explicitKind) : null;
      const rootEl = document.documentElement;
      const nextKey = site ? `active:${site}` : "inactive";
      rootEl.classList.toggle("notidian-panel-active", site !== null);
      rootEl.classList.toggle("notidian-site-youtube", site === "youtube");
      rootEl.classList.toggle("notidian-site-bilibili", site === "bilibili");

      if (nextKey !== appliedLayoutKey) {
        appliedLayoutKey = nextKey;
        const kickResize = () => window.dispatchEvent(new Event("resize"));
        requestAnimationFrame(kickResize);
        clearTimeout(layoutResizeTimer);
        layoutResizeTimer = setTimeout(kickResize, 180);
      }
    }

    function syncInitialPanelState() {
      void chrome.runtime
        .sendMessage({ kind: "get-panel-state" })
        .then((reply: { active?: boolean } | undefined) => {
          if (typeof reply?.active === "boolean") {
            panelActive = reply.active;
            applyPanelLayout();
          }
        })
        .catch(() => undefined);
    }

    chrome.runtime.onMessage.addListener(function onMessage(message: PlayerCommand, sender, reply) {
      if (sender.id !== chrome.runtime.id || !message || typeof message !== "object") return;
      if (message.kind === "panel-state") {
        panelActive = Boolean(message.active);
        applyPanelLayout();
        reply(true);
        return;
      }
      if (message.kind === "chapters-updated") {
        chapterBar.applyUpdate(message);
        reply(true);
        return;
      }
      if (message.kind === "capture-frame") {
        void captureVideoFrame(message.seekMs).then(
          (result) => reply(result),
          () => reply({ error: "截图失败" } satisfies FrameCaptureReply),
        );
        return true;
      }
      if (message.kind === "inspect") {
        reply(inspect());
        return;
      }
      const video = currentVideo();
      if (!video) {
        reply(false);
        return;
      }
      if (message.kind === "seek" && Number.isFinite(message.value)) {
        video.currentTime = Math.max(0, message.value / 1000);
        if (video.paused) void video.play().catch(() => undefined);
      }
      if (message.kind === "rate" && Number.isFinite(message.value)) {
        video.playbackRate = Math.max(0.25, Math.min(4, message.value));
      }
      if (message.kind === "paused") {
        if (message.value) video.pause();
        else void video.play().catch(() => undefined);
      }
      reply(true);
    });

    // ------------------------------------------------------------------
    // Primary action-bar Summary button
    // ------------------------------------------------------------------
    const button = document.createElement("button");
    button.type = "button";
    button.className = "notidian-page-button";
    button.addEventListener("click", () => {
      void chrome.runtime.sendMessage({ kind: "open-panel" }).catch(() => undefined);
    });

    function updateButtonLabel(kind: "youtube" | "bilibili" | "wechat") {
      const zh = isZhPage();
      const label = kind === "wechat" ? (zh ? "阅读笔记" : "Read & Note") : zh ? "摘要" : "Summary";
      button.title = zh ? "打开 Notidian 侧边栏" : "Open Notidian side panel";
      button.className =
        "notidian-page-button " +
        (kind === "youtube"
          ? "notidian-yt-button"
          : kind === "bilibili"
            ? "notidian-bili-button"
            : "notidian-wx-button");
      if (button.dataset.label !== label) {
        button.dataset.label = label;
        button.innerHTML = DIGEST_ICON_SVG + "<span>" + label + "</span>";
      }
    }

    // ------------------------------------------------------------------
    // Floating player-overlay Note button (YouTube & Bilibili top-right)
    // Clicking auto-recognizes the current subtitle and saves it into Notes
    // ------------------------------------------------------------------
    const notePill = document.createElement("button");
    notePill.type = "button";
    notePill.className = "notidian-note-pill";
    let notePillBusy = false;
    let notePillResetTimer: ReturnType<typeof setTimeout> | undefined;

    function setNotePillState(mode: "idle" | "busy" | "saved") {
      const zh = isZhPage();
      notePill.disabled = mode === "busy";
      notePill.classList.toggle("saved", mode === "saved");
      notePill.classList.toggle("busy", mode === "busy");
      const label =
        mode === "busy"
          ? zh ? "识别中…" : "Saving…"
          : mode === "saved"
            ? zh ? "已添加" : "Saved"
            : zh ? "笔记" : "Note";
      notePill.title = zh ? "自动识别当前播放字幕并添加到笔记（按 N 可手动批注）" : "Save current subtitle to Notes (press N to add comment)";
      if (notePill.dataset.label !== label) {
        notePill.dataset.label = label;
        notePill.innerHTML = NOTE_ICON_SVG + "<span>" + label + "</span>";
      }
    }

    async function saveQuickSubtitleNote() {
      if (notePillBusy) return;
      const video = currentVideo();
      const url = getUrl();
      if (!video || !parseSource(url)) return;
      const zh = isZhPage();
      const rawTimeMs = Math.round(video.currentTime * 1000);
      notePillBusy = true;
      clearTimeout(notePillResetTimer);
      setNotePillState("busy");
      try {
        const reply = (await chrome.runtime.sendMessage({
          kind: "quick-note",
          url,
          timeMs: rawTimeMs,
        })) as { data?: { saved: boolean; timestampedUrl: string; text: string }; error?: string } | undefined;
        if (reply?.data?.saved) {
          setNotePillState("saved");
          showToast(zh ? "已识别字幕并添加到笔记" : "Subtitle added to Notes", reply.data.timestampedUrl);
          notePillResetTimer = setTimeout(() => setNotePillState("idle"), 1_600);
        } else {
          setNotePillState("idle");
          showToast(reply?.error || (zh ? "未能获取当前视频字幕" : "Unable to read video captions"));
        }
      } catch {
        setNotePillState("idle");
        showToast(zh ? "添加笔记失败" : "Failed to save note");
      } finally {
        notePillBusy = false;
      }
    }

    notePill.addEventListener("click", (event) => {
      event.stopPropagation();
      void saveQuickSubtitleNote();
    });

    // ------------------------------------------------------------------
    // Interactive Note Composer & Saved Toast
    // ------------------------------------------------------------------
    let activeComposer: HTMLElement | null = null;
    let activeToast: HTMLElement | null = null;
    let toastTimer: ReturnType<typeof setTimeout> | undefined;

    function showToast(message: string, link?: string) {
      activeToast?.remove();
      clearTimeout(toastTimer);
      const zh = isZhPage();
      const toast = document.createElement("div");
      toast.className = "notidian-toast";
      const span = document.createElement("span");
      span.textContent = message;
      toast.appendChild(span);
      if (link) {
        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "notidian-toast-copy";
        copyBtn.textContent = zh ? "复制链接" : "Copy link";
        copyBtn.addEventListener("click", () => {
          void navigator.clipboard.writeText(link).then(() => {
            copyBtn.textContent = zh ? "已复制" : "Copied";
          });
        });
        toast.appendChild(copyBtn);
      }
      document.body.appendChild(toast);
      activeToast = toast;
      toastTimer = setTimeout(() => {
        toast.remove();
        if (activeToast === toast) activeToast = null;
      }, 4_000);
    }

    async function openNoteComposer() {
      const video = currentVideo();
      const url = getUrl();
      if (!video || !parseSource(url)) return;
      const zh = isZhPage();
      const rawTimeMs = Math.round(video.currentTime * 1000);
      const wasPlaying = !video.paused;
      if (wasPlaying) video.pause();

      activeComposer?.remove();
      const composer = document.createElement("div");
      composer.className = "notidian-composer";

      const head = document.createElement("div");
      head.className = "notidian-composer-head";
      const titleSpan = document.createElement("span");
      titleSpan.textContent = zh ? "保存时间戳笔记" : "Save timestamp note";
      const timeBadge = document.createElement("span");
      timeBadge.className = "notidian-composer-time";
      timeBadge.textContent = formatTime(Math.max(0, rawTimeMs - 3_000));
      head.append(titleSpan, timeBadge);

      const noteArea = document.createElement("textarea");
      noteArea.rows = 3;
      noteArea.placeholder = zh ? "正在提取并整理该时间点字幕…" : "Extracting & polishing caption around this moment…";

      const commentArea = document.createElement("textarea");
      commentArea.rows = 2;
      commentArea.placeholder = zh ? "添加个人批注（可选，Enter 保存）" : "Add a comment (optional, Enter to save)";

      const actions = document.createElement("div");
      actions.className = "notidian-composer-actions";
      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "notidian-composer-btn";
      cancelBtn.textContent = zh ? "取消" : "Cancel";
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "notidian-composer-btn";
      copyBtn.textContent = zh ? "复制链接" : "Copy link";
      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "notidian-composer-btn primary";
      saveBtn.textContent = zh ? "保存" : "Save";
      actions.append(cancelBtn, copyBtn, saveBtn);

      composer.append(head, noteArea, commentArea, actions);
      document.body.appendChild(composer);
      activeComposer = composer;
      commentArea.focus();

      let drafted: DraftNoteReply = {
        sourceId: "",
        text: "",
        startMs: Math.max(0, rawTimeMs - 3_000),
        timestampedUrl: url,
      };

      const close = () => {
        composer.remove();
        if (activeComposer === composer) activeComposer = null;
        if (wasPlaying) void video.play().catch(() => undefined);
      };

      cancelBtn.addEventListener("click", close);
      copyBtn.addEventListener("click", () => {
        void navigator.clipboard.writeText(drafted.timestampedUrl).then(() => {
          copyBtn.textContent = zh ? "已复制" : "Copied";
        });
      });

      const doSave = async () => {
        saveBtn.disabled = true;
        try {
          const reply = (await chrome.runtime.sendMessage({
            kind: "commit-note",
            text: noteArea.value.trim() || drafted.text || (zh ? "播放笔记" : "Video note"),
            annotation: commentArea.value.trim() || undefined,
            startMs: drafted.startMs,
            segmentId: drafted.segmentId,
          })) as { data?: { saved: boolean; timestampedUrl: string; text: string }; error?: string } | undefined;
          close();
          if (reply?.data?.saved) {
            notePill.classList.add("saved");
            setTimeout(() => notePill.classList.remove("saved"), 1_500);
            showToast(zh ? "笔记已保存" : "Note saved", reply.data.timestampedUrl);
          } else {
            showToast(reply?.error || (zh ? "请先打开侧边栏加载字幕" : "Open side panel to load captions first"));
          }
        } catch {
          close();
          showToast(zh ? "保存失败" : "Save failed");
        }
      };

      saveBtn.addEventListener("click", () => {
        void doSave();
      });

      composer.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          close();
        } else if (event.key === "Enter" && !event.shiftKey && !event.isComposing && event.target === commentArea) {
          event.preventDefault();
          void doSave();
        }
      });

      // Draft in background while composer is already open
      try {
        const reply = (await chrome.runtime.sendMessage({
          kind: "draft-note",
          timeMs: rawTimeMs,
        })) as { data?: DraftNoteReply; error?: string } | undefined;
        if (reply?.data) {
          drafted = reply.data;
          timeBadge.textContent = formatTime(drafted.startMs);
          if (!noteArea.value.trim()) noteArea.value = drafted.text;
        }
        noteArea.placeholder = zh ? "输入笔记内容…" : "Write note text…";
      } catch {
        noteArea.placeholder = zh ? "输入笔记内容…" : "Write note text…";
      }
    }

    // ------------------------------------------------------------------
    // Bilibili hydration guard (1.2s settle after load + video mount)
    // ------------------------------------------------------------------
    let biliReady = location.hostname !== "www.bilibili.com";
    let biliArming = false;
    function ensureBiliReady() {
      if (biliReady || biliArming) return;
      if (document.readyState === "complete" && currentVideo()) {
        biliArming = true;
        context.setTimeout(() => {
          biliReady = true;
          reconcile();
        }, 1_200);
      }
    }

    function findYouTubeHost(): HTMLElement | null {
      const candidates = [
        ...document.querySelectorAll("ytd-watch-metadata #actions #top-level-buttons-computed"),
        ...document.querySelectorAll("ytd-watch-metadata #top-level-buttons-computed"),
        ...document.querySelectorAll("ytd-watch-metadata #actions #flexible-item-buttons"),
        ...document.querySelectorAll("#actions-inner #menu"),
        ...document.querySelectorAll("ytd-watch-metadata #actions-inner"),
        ...document.querySelectorAll("ytd-watch-metadata #owner"),
        ...document.querySelectorAll("#above-the-fold #top-row"),
        ...document.querySelectorAll(".slim-video-action-bar-actions"),
      ];
      return candidates.find(isVisibleHost) ?? null;
    }

    function reconcilePlayerOverlay(kind: "youtube" | "bilibili") {
      const playerHost = document.querySelector<HTMLElement>(
        kind === "youtube"
          ? "#movie_player, #shorts-player, .html5-video-player"
          : ".bpx-player-video-area, #bilibili-player",
      );
      if (!playerHost) {
        notePill.remove();
        return;
      }
      if (!notePillBusy && !notePill.classList.contains("saved")) {
        setNotePillState("idle");
      }
      if (notePill.parentElement !== playerHost) {
        if (getComputedStyle(playerHost).position === "static") {
          playerHost.style.position = "relative";
        }
        playerHost.appendChild(notePill);
      }
    }

    const reconcile = () => {
      const url = getUrl();
      const parsed = parseSource(url);
      const kind = parsed?.kind;
      applyPanelLayout(kind);
      if (!kind || !parsed) {
        button.remove();
        notePill.remove();
        chapterBar.unmount();
        return;
      }
      if (kind === "bilibili") {
        ensureBiliReady();
        if (!biliReady) return;
      }
      updateButtonLabel(kind);

      let toolbar: Element | null = null;
      if (kind === "youtube") {
        toolbar = findYouTubeHost();
      } else if (kind === "bilibili") {
        toolbar = document.querySelector(".video-toolbar-left, .video-toolbar-container");
      } else {
        toolbar = document.querySelector("#meta_content");
      }
      if (toolbar && button.parentElement !== toolbar) {
        toolbar.prepend(button);
      }
      if (kind === "youtube" || kind === "bilibili") {
        reconcilePlayerOverlay(kind);
        chapterBar.reconcile(kind, parsed.id, url);
      } else {
        notePill.remove();
        chapterBar.unmount();
      }
    };

    let reconcileTimer: ReturnType<typeof setTimeout> | undefined;
    const scheduleReconcile = () => {
      clearTimeout(reconcileTimer);
      reconcileTimer = setTimeout(reconcile, 180);
    };

    const observer = new MutationObserver(scheduleReconcile);
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }
    context.addEventListener(window, "resize", scheduleReconcile);
    context.addEventListener(window, "load", scheduleReconcile);
    context.addEventListener(window, "yt-navigate-finish", () => {
      button.remove();
      notePill.remove();
      activeComposer?.remove();
      chapterBar.unmount();
      applyPanelLayout();
      syncInitialPanelState();
      scheduleReconcile();
    });
    context.addEventListener(window, "yt-page-data-updated", scheduleReconcile);
    context.addEventListener(window, "popstate", scheduleReconcile);

    syncInitialPanelState();
    reconcile();
    context.setInterval(reconcile, 1_200);

    context.addEventListener(document, "keydown", (event) => {
      if (
        event.key.toLowerCase() !== "n" ||
        event.repeat ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.composedPath().some(
          (node) => node instanceof HTMLElement && (node.isContentEditable || node.matches("input, textarea, select")),
        )
      ) {
        return;
      }
      if (currentVideo() && parseSource(getUrl())) {
        event.preventDefault();
        void openNoteComposer();
      }
    });

    context.onInvalidated(() => {
      observer.disconnect();
      clearTimeout(reconcileTimer);
      clearTimeout(layoutResizeTimer);
      clearTimeout(notePillResetTimer);
      clearTimeout(toastTimer);
      document.documentElement.classList.remove("notidian-panel-active", "notidian-site-youtube", "notidian-site-bilibili");
      chapterBar.unmount();
      button.remove();
      notePill.remove();
      activeComposer?.remove();
      activeToast?.remove();
    });
  },
});
