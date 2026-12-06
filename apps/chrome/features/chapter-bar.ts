import { formatTime } from "@notidian/core/source";
import { buildChapterTimeline, findActiveChapter, summarizeOneSentence } from "@notidian/core/timeline";
import type { ChapterSpan } from "@notidian/core/timeline";
import type { Overview } from "@notidian/core/source";
import type { VideoChaptersReply } from "../adapters/messages";

const CHAPTER_BAR_CSS = `
:host {
  display: block;
  width: 100%;
  box-sizing: border-box;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  position: relative;
  z-index: 40;
}

.cb-root {
  --cb-bg: #ffffff;
  --cb-border: rgba(15, 23, 42, 0.1);
  --cb-text: #1e293b;
  --cb-muted: #64748b;
  --cb-btn-bg: rgba(15, 23, 42, 0.05);
  --cb-btn-hover: rgba(15, 23, 42, 0.1);
  --cb-accent: #3b82f6;
  --cb-accent-soft: rgba(59, 130, 246, 0.12);
  margin: 10px 0 8px;
  padding: 9px 12px 11px;
  border-radius: 10px;
  background: var(--cb-bg);
  border: 1px solid var(--cb-border);
  color: var(--cb-text);
  box-sizing: border-box;
  position: relative;
}

.cb-root.dark {
  --cb-bg: #18191e;
  --cb-border: rgba(255, 255, 255, 0.11);
  --cb-text: #f1f5f9;
  --cb-muted: #94a3b8;
  --cb-btn-bg: rgba(255, 255, 255, 0.08);
  --cb-btn-hover: rgba(255, 255, 255, 0.15);
  --cb-accent: #3b82f6;
  --cb-accent-soft: rgba(59, 130, 246, 0.18);
}

.cb-root.collapsed {
  padding: 6px 10px;
}

.cb-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 8px;
  min-height: 22px;
}

.cb-root.collapsed .cb-head {
  display: none;
}

.cb-current {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  flex: 1;
}

.cb-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  flex: none;
  background: var(--cb-accent);
}

.cb-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--cb-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cb-count {
  font-size: 11px;
  color: var(--cb-muted);
  background: var(--cb-btn-bg);
  padding: 1px 6px;
  border-radius: 999px;
  flex: none;
}

.cb-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
}

.cb-btn {
  appearance: none;
  border: none;
  background: var(--cb-btn-bg);
  color: var(--cb-muted);
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1;
  padding: 5px 9px;
  border-radius: 999px;
  cursor: pointer;
  transition: background 140ms ease, color 140ms ease;
}

.cb-btn:hover {
  background: var(--cb-btn-hover);
  color: var(--cb-text);
}

.cb-btn.primary {
  background: var(--cb-accent-soft);
  color: var(--cb-accent);
  font-weight: 600;
}

.cb-btn.primary:hover {
  background: var(--cb-accent);
  color: #ffffff;
}

.cb-btn:disabled {
  opacity: 0.6;
  cursor: wait;
}

/* Fixed-height track container: zero layout shift on hover to prevent vertical jitter */
.cb-track-wrap {
  position: relative;
  padding: 6px 0;
  cursor: pointer;
  user-select: none;
}

.cb-root.collapsed .cb-track-wrap {
  padding: 4px 0;
}

.cb-track {
  position: relative;
  width: 100%;
  height: 10px;
  display: flex;
  align-items: center;
  gap: 2px;
  border-radius: 6px;
}

.cb-root.collapsed .cb-track {
  height: 6px;
}

.cb-seg {
  position: relative;
  height: 100%;
  border-radius: 4px;
  overflow: hidden;
  background: rgba(148, 163, 184, 0.22);
  transition: filter 120ms ease, box-shadow 120ms ease;
  min-width: 4px;
}

.cb-seg-bg {
  position: absolute;
  inset: 0;
  opacity: 0.44;
  transition: opacity 120ms ease;
}

.cb-seg-fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: 0%;
  opacity: 0.96;
}

.cb-seg.active .cb-seg-bg {
  opacity: 0.62;
}

.cb-seg.hovered {
  filter: brightness(1.08);
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.45) inset;
  z-index: 2;
}

.cb-seg.hovered .cb-seg-bg {
  opacity: 0.92;
}

.cb-playhead {
  position: absolute;
  top: 50%;
  left: 0%;
  width: 3px;
  height: 16px;
  border-radius: 999px;
  background: #ffffff;
  box-shadow: 0 0 0 1.5px rgba(15, 23, 42, 0.35), 0 2px 6px rgba(15, 23, 42, 0.3);
  transform: translate(-50%, -50%);
  pointer-events: none;
  z-index: 5;
  transition: left 120ms linear;
}

.cb-root.collapsed .cb-playhead {
  height: 12px;
}

/* Trigger & Loading state */
.cb-empty {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.cb-empty-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.cb-spark {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: #3b82f6;
  flex: none;
}

.cb-empty-label {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--cb-text);
  flex: none;
}

.cb-empty-hint {
  font-size: 12px;
  color: var(--cb-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cb-error {
  font-size: 12px;
  color: #ef4444;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cb-shimmer {
  height: 6px;
  border-radius: 999px;
  margin-top: 8px;
  background: linear-gradient(90deg, rgba(59, 130, 246, 0.18), rgba(59, 130, 246, 0.72), rgba(59, 130, 246, 0.18));
  background-size: 240% 100%;
  animation: cb-pulse 1.5s linear infinite;
}

@keyframes cb-pulse {
  0% { background-position: 100% 0; }
  100% { background-position: -100% 0; }
}
`;

// Dedicated top-layer viewport portal so the hover card ALWAYS renders above YouTube/Bilibili player controls
const TOOLTIP_PORTAL_CSS = `
:host {
  position: fixed;
  inset: 0;
  z-index: 2147483647;
  pointer-events: none;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
}

.cb-tooltip {
  --cb-text: #1e293b;
  --cb-muted: #64748b;
  --cb-tooltip-bg: rgba(255, 255, 255, 0.98);
  --cb-tooltip-border: rgba(15, 23, 42, 0.12);
  --cb-shadow: 0 10px 28px rgba(15, 23, 42, 0.16);
  position: fixed;
  left: 0;
  bottom: 0;
  width: 280px;
  max-width: calc(100vw - 24px);
  padding: 9px 12px 10px;
  border-radius: 10px;
  background: var(--cb-tooltip-bg);
  border: 1px solid var(--cb-tooltip-border);
  box-shadow: var(--cb-shadow);
  backdrop-filter: blur(12px);
  pointer-events: none;
  opacity: 0;
  visibility: hidden;
  transition: opacity 100ms ease;
  box-sizing: border-box;
}

.cb-tooltip.dark {
  --cb-text: #f1f5f9;
  --cb-muted: #94a3b8;
  --cb-tooltip-bg: rgba(22, 24, 31, 0.98);
  --cb-tooltip-border: rgba(255, 255, 255, 0.15);
  --cb-shadow: 0 12px 34px rgba(0, 0, 0, 0.52);
}

.cb-tooltip.visible {
  opacity: 1;
  visibility: visible;
}

.cb-tip-range {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  font-weight: 500;
  color: var(--cb-muted);
  font-variant-numeric: tabular-nums;
  margin-bottom: 4px;
}

.cb-tip-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  flex: none;
}

.cb-tip-title {
  font-size: 13px;
  font-weight: 650;
  line-height: 1.38;
  color: var(--cb-text);
  margin: 0;
}

.cb-tip-desc {
  font-size: 12px;
  line-height: 1.48;
  color: var(--cb-muted);
  margin: 4px 0 0;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
`;

export interface ChapterBarHostCallbacks {
  getVideo: () => HTMLVideoElement | null;
  getUrl: () => string;
  isZh: () => boolean;
  openPanel: () => void;
}

function detectDarkPage(kind: "youtube" | "bilibili"): boolean {
  if (kind === "youtube") {
    return document.documentElement.hasAttribute("dark");
  }
  const htmlClass = document.documentElement.className + " " + (document.body?.className || "");
  if (/\bdark\b/iu.test(htmlClass)) return true;
  if (document.body) {
    const bg = getComputedStyle(document.body).backgroundColor;
    const match = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/u);
    if (match) {
      const lum = Number(match[1]) * 0.299 + Number(match[2]) * 0.587 + Number(match[3]) * 0.114;
      if (lum < 120) return true;
      if (lum > 180) return false;
    }
  }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
}

export class VideoChapterBar {
  private readonly host: HTMLDivElement;
  private readonly shadow: ShadowRoot;
  private readonly root: HTMLDivElement;
  private readonly portalHost: HTMLDivElement;
  private readonly portalShadow: ShadowRoot;
  private readonly tooltipEl: HTMLDivElement;
  private readonly callbacks: ChapterBarHostCallbacks;

  private kind: "youtube" | "bilibili" | null = null;
  private isDark = false;
  private sourceId = "";
  private pageUrl = "";
  private overview: Overview | undefined;
  private storedDurationMs = 0;
  private showBar = true;
  private autoGenerate = false;
  private hasAi = false;
  private generating = false;
  private errorText = "";
  private dismissedForSource = new Set<string>();
  private autoTriggeredForSource = new Set<string>();
  private collapsed = false;

  private spans: ChapterSpan[] = [];
  private segEls: HTMLDivElement[] = [];
  private fillEls: HTMLDivElement[] = [];
  private playheadEl: HTMLDivElement | null = null;
  private activeDotEl: HTMLSpanElement | null = null;
  private activeTitleEl: HTMLSpanElement | null = null;
  private hoveredIdx = -1;

  private boundVideo: HTMLVideoElement | null = null;
  private readonly onVideoTime = () => this.syncPlayhead();
  private readonly onVideoMeta = () => {
    if (this.overview?.chapters?.length) {
      this.render();
      this.syncPlayhead();
    }
  };
  private readonly onWindowScroll = () => this.hideTooltip();

  constructor(callbacks: ChapterBarHostCallbacks) {
    this.callbacks = callbacks;
    this.host = document.createElement("div");
    this.host.className = "notidian-chapter-host";
    this.shadow = this.host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = CHAPTER_BAR_CSS;
    this.root = document.createElement("div");
    this.root.className = "cb-root";
    this.shadow.append(style, this.root);

    // Top-level fixed portal mounted directly under <html> to guarantee tooltip paints above player bars
    this.portalHost = document.createElement("div");
    this.portalHost.className = "notidian-chapter-tooltip-portal";
    this.portalShadow = this.portalHost.attachShadow({ mode: "open" });
    const portalStyle = document.createElement("style");
    portalStyle.textContent = TOOLTIP_PORTAL_CSS;
    this.tooltipEl = document.createElement("div");
    this.tooltipEl.className = "cb-tooltip";
    this.portalShadow.append(portalStyle, this.tooltipEl);
  }

  private ensurePortalMounted() {
    const parent = document.documentElement || document.body;
    if (parent && this.portalHost.parentElement !== parent) {
      parent.appendChild(this.portalHost);
    }
  }

  private getEffectiveDurationMs(): number {
    const video = this.callbacks.getVideo();
    if (video && Number.isFinite(video.duration) && video.duration > 1) {
      return Math.round(video.duration * 1000);
    }
    return this.storedDurationMs;
  }

  private bindVideo(video: HTMLVideoElement | null) {
    if (this.boundVideo === video) return;
    if (this.boundVideo) {
      this.boundVideo.removeEventListener("timeupdate", this.onVideoTime);
      this.boundVideo.removeEventListener("seeked", this.onVideoTime);
      this.boundVideo.removeEventListener("loadedmetadata", this.onVideoMeta);
      this.boundVideo.removeEventListener("durationchange", this.onVideoMeta);
    }
    this.boundVideo = video;
    if (video) {
      video.addEventListener("timeupdate", this.onVideoTime, { passive: true });
      video.addEventListener("seeked", this.onVideoTime, { passive: true });
      video.addEventListener("loadedmetadata", this.onVideoMeta, { passive: true });
      video.addEventListener("durationchange", this.onVideoMeta, { passive: true });
    }
  }

  private findMountAnchor(kind: "youtube" | "bilibili"): { parent: Element; before: Element | null } | null {
    if (kind === "bilibili") {
      const playerWrap =
        document.querySelector("#playerWrap") ??
        document.querySelector("#bilibili-player");
      if (!playerWrap?.parentElement) return null;
      return { parent: playerWrap.parentElement, before: playerWrap.nextElementSibling };
    }
    // YouTube: works across ytd-watch-flexy, ytd-watch-grid, Theater mode, and m.youtube.com
    const below = document.querySelector("#below");
    if (below) {
      return { parent: below, before: below.firstElementChild };
    }
    const aboveTheFold = document.querySelector("#above-the-fold");
    if (aboveTheFold?.parentElement) {
      return { parent: aboveTheFold.parentElement, before: aboveTheFold };
    }
    const player = document.querySelector("#player-full-bleed-container, #player-container-outer, #player, .player-container");
    if (player?.parentElement) {
      return { parent: player.parentElement, before: player.nextElementSibling };
    }
    return null;
  }

  public reconcile(kind: "youtube" | "bilibili" | null, sourceId: string, url: string) {
    if (!kind || !sourceId) {
      this.unmount();
      return;
    }

    const sourceChanged = this.sourceId !== sourceId;
    this.kind = kind;
    this.pageUrl = url;
    this.bindVideo(this.callbacks.getVideo());

    if (sourceChanged) {
      this.sourceId = sourceId;
      this.overview = undefined;
      this.storedDurationMs = 0;
      this.generating = false;
      this.errorText = "";
      this.hideTooltip();
      void this.fetchState(url, sourceId);
    }

    if (!this.showBar || this.dismissedForSource.has(sourceId)) {
      this.hideTooltip();
      this.host.remove();
      return;
    }

    const anchor = this.findMountAnchor(kind);
    if (!anchor) return;
    if (this.host.parentElement !== anchor.parent || this.host.nextElementSibling !== anchor.before) {
      anchor.parent.insertBefore(this.host, anchor.before);
    }

    this.isDark = detectDarkPage(kind);
    this.root.classList.toggle("dark", this.isDark);
    this.tooltipEl.classList.toggle("dark", this.isDark);
    if (sourceChanged || !this.root.hasChildNodes()) {
      this.render();
    }
    this.syncPlayhead();
  }

  public applyUpdate(payload: { sourceId: string; overview?: Overview; durationMs?: number; showBar?: boolean }) {
    if (payload.showBar !== undefined) {
      this.showBar = payload.showBar;
      if (!this.showBar) {
        this.hideTooltip();
        this.host.remove();
        return;
      }
    }
    if (!payload.sourceId || payload.sourceId !== this.sourceId) return;
    this.overview = payload.overview;
    if (payload.durationMs && payload.durationMs > 0) this.storedDurationMs = payload.durationMs;
    this.generating = false;
    this.errorText = "";
    this.dismissedForSource.delete(payload.sourceId);
    this.render();
    this.syncPlayhead();
  }

  private async fetchState(url: string, expectedSourceId: string) {
    try {
      const reply = (await chrome.runtime.sendMessage({
        kind: "get-video-chapters",
        url,
      })) as { data?: VideoChaptersReply; error?: string } | undefined;
      if (this.sourceId !== expectedSourceId || !reply?.data) return;
      const data = reply.data;
      this.showBar = data.showBar;
      this.autoGenerate = data.autoGenerate;
      this.hasAi = data.hasAi;
      this.overview = data.overview;
      this.generating = data.generating;
      if (data.accent && /^#[0-9a-f]{6}$/iu.test(data.accent)) {
        document.documentElement.style.setProperty("--notidian-accent", data.accent);
        this.root.style.setProperty("--cb-accent", data.accent);
      }
      if (data.durationMs && data.durationMs > 0) this.storedDurationMs = data.durationMs;

      if (!this.showBar) {
        this.hideTooltip();
        this.host.remove();
        return;
      }

      this.render();
      this.syncPlayhead();

      if (
        !this.overview?.chapters?.length &&
        this.autoGenerate &&
        this.hasAi &&
        !this.generating &&
        !this.autoTriggeredForSource.has(expectedSourceId)
      ) {
        this.autoTriggeredForSource.add(expectedSourceId);
        void this.triggerGenerate();
      }
    } catch {
      /* Ignore transient messaging error during navigation */
    }
  }

  private async triggerGenerate() {
    if (this.generating || !this.pageUrl || !this.sourceId) return;
    const targetId = this.sourceId;
    this.generating = true;
    this.errorText = "";
    this.render();
    try {
      const reply = (await chrome.runtime.sendMessage({
        kind: "generate-video-chapters",
        url: this.pageUrl,
      })) as { data?: VideoChaptersReply; error?: string } | undefined;
      if (this.sourceId !== targetId) return;
      if (reply?.data?.overview?.chapters?.length) {
        this.overview = reply.data.overview;
        if (reply.data.durationMs) this.storedDurationMs = reply.data.durationMs;
        this.generating = false;
        this.errorText = "";
      } else {
        this.generating = false;
        this.errorText = reply?.error || (this.callbacks.isZh() ? "未能生成章节概览" : "Failed to generate chapters");
      }
    } catch (error) {
      if (this.sourceId !== targetId) return;
      this.generating = false;
      this.errorText = error instanceof Error ? error.message : (this.callbacks.isZh() ? "生成失败" : "Generation failed");
    }
    this.render();
    this.syncPlayhead();
  }

  private render() {
    const zh = this.callbacks.isZh();
    this.hideTooltip();
    this.root.classList.toggle("collapsed", this.collapsed && Boolean(this.overview?.chapters?.length));
    this.root.innerHTML = "";
    this.segEls = [];
    this.fillEls = [];
    this.playheadEl = null;
    this.activeDotEl = null;
    this.activeTitleEl = null;

    const chapters = this.overview?.chapters ?? [];
    if (!chapters.length) {
      this.renderEmptyOrLoading(zh);
      return;
    }

    const durationMs = this.getEffectiveDurationMs();
    this.spans = buildChapterTimeline(chapters, durationMs, zh ? "开场" : "Intro");
    if (!this.spans.length) {
      this.renderEmptyOrLoading(zh);
      return;
    }

    // Header row: active chapter color dot + clean title + chapter count (minimal, no extra action buttons)
    const head = document.createElement("div");
    head.className = "cb-head";

    const current = document.createElement("div");
    current.className = "cb-current";
    const dot = document.createElement("span");
    dot.className = "cb-dot";
    const title = document.createElement("span");
    title.className = "cb-title";
    const count = document.createElement("span");
    count.className = "cb-count";
    const realCount = this.spans.filter((s) => !s.isIntro).length || this.spans.length;
    count.textContent = zh ? `${realCount} 章节` : `${realCount} chapters`;
    current.append(dot, title, count);
    this.activeDotEl = dot;
    this.activeTitleEl = title;

    head.appendChild(current);
    this.root.appendChild(head);

    // Multi-color segmented progress track (stable fixed height — zero jitter!)
    const trackWrap = document.createElement("div");
    trackWrap.className = "cb-track-wrap";

    const track = document.createElement("div");
    track.className = "cb-track";

    for (let i = 0; i < this.spans.length; i += 1) {
      const span = this.spans[i]!;
      const seg = document.createElement("div");
      seg.className = "cb-seg";
      seg.style.flexGrow = String(Math.max(0.5, span.widthPct));
      seg.style.flexBasis = "0%";

      const bg = document.createElement("div");
      bg.className = "cb-seg-bg";
      bg.style.backgroundColor = span.color;

      const fill = document.createElement("div");
      fill.className = "cb-seg-fill";
      fill.style.backgroundColor = span.color;

      seg.append(bg, fill);
      track.appendChild(seg);
      this.segEls.push(seg);
      this.fillEls.push(fill);
    }

    const playhead = document.createElement("div");
    playhead.className = "cb-playhead";
    track.appendChild(playhead);
    this.playheadEl = playhead;

    const computeHover = (clientX: number) => {
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return null;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const total = this.spans.at(-1)?.endMs ?? this.getEffectiveDurationMs();
      const targetMs = Math.round(ratio * total);
      let spanIdx = this.spans.length - 1;
      for (let i = 0; i < this.spans.length; i += 1) {
        if (targetMs < this.spans[i]!.endMs || i === this.spans.length - 1) {
          spanIdx = i;
          break;
        }
      }
      return { ratio, targetMs, spanIdx, rect };
    };

    trackWrap.addEventListener("pointermove", (event) => {
      const info = computeHover(event.clientX);
      if (!info) return;
      this.showTooltip(info.spanIdx, info.ratio, info.rect);
    });

    trackWrap.addEventListener("pointerleave", () => {
      this.hideTooltip();
    });

    trackWrap.addEventListener("click", (event) => {
      const info = computeHover(event.clientX);
      if (!info) return;
      const video = this.callbacks.getVideo();
      if (video) {
        video.currentTime = Math.max(0, info.targetMs / 1000);
        if (video.paused) void video.play().catch(() => undefined);
      }
      if (this.collapsed) {
        this.collapsed = false;
        this.render();
      }
      this.syncPlayhead();
    });

    trackWrap.appendChild(track);
    this.root.appendChild(trackWrap);
  }

  private renderEmptyOrLoading(zh: boolean) {
    const row = document.createElement("div");
    row.className = "cb-empty";

    const left = document.createElement("div");
    left.className = "cb-empty-left";

    const spark = document.createElement("span");
    spark.className = "cb-spark";
    const label = document.createElement("span");
    label.className = "cb-empty-label";
    label.textContent = zh ? "章节概览" : "Chapter Timeline";

    const hint = document.createElement("span");
    if (this.errorText) {
      hint.className = "cb-error";
      hint.textContent = this.errorText;
    } else if (this.generating) {
      hint.className = "cb-empty-hint";
      hint.textContent = zh ? "正在分析字幕并生成多色章节进度条…" : "Analyzing transcript and building chapter timeline…";
    } else {
      hint.className = "cb-empty-hint";
      hint.textContent = zh
        ? "生成后可在视频下方按色块预览章节内容并点击跳转"
        : "Generate colored chapter segments below the video with hover summaries";
    }

    left.append(spark, label, hint);

    const actions = document.createElement("div");
    actions.className = "cb-actions";

    const genBtn = document.createElement("button");
    genBtn.type = "button";
    genBtn.className = "cb-btn primary";
    genBtn.disabled = this.generating;
    genBtn.textContent = this.generating
      ? zh ? "生成中…" : "Generating…"
      : this.errorText
        ? zh ? "重试" : "Retry"
        : zh ? "生成章节进度条" : "Generate Chapters";
    genBtn.addEventListener("click", () => {
      void this.triggerGenerate();
    });

    const hideBtn = document.createElement("button");
    hideBtn.type = "button";
    hideBtn.className = "cb-btn";
    hideBtn.textContent = "×";
    hideBtn.title = zh ? "本视频暂时隐藏" : "Hide for this video";
    hideBtn.addEventListener("click", () => {
      if (this.sourceId) this.dismissedForSource.add(this.sourceId);
      this.hideTooltip();
      this.host.remove();
    });

    actions.append(genBtn, hideBtn);
    row.append(left, actions);
    this.root.appendChild(row);

    if (this.generating) {
      const shimmer = document.createElement("div");
      shimmer.className = "cb-shimmer";
      this.root.appendChild(shimmer);
    }
  }

  private showTooltip(spanIdx: number, ratio: number, trackRect: DOMRect) {
    const span = this.spans[spanIdx];
    if (!span) return;

    this.ensurePortalMounted();
    this.tooltipEl.classList.toggle("dark", this.isDark);

    // Only rebuild DOM content when moving to a different chapter segment
    if (this.hoveredIdx !== spanIdx) {
      if (this.hoveredIdx >= 0) this.segEls[this.hoveredIdx]?.classList.remove("hovered");
      this.hoveredIdx = spanIdx;
      this.segEls[spanIdx]?.classList.add("hovered");

      this.tooltipEl.innerHTML = "";

      const rangeRow = document.createElement("div");
      rangeRow.className = "cb-tip-range";
      const dot = document.createElement("span");
      dot.className = "cb-tip-dot";
      dot.style.backgroundColor = span.color;
      const rangeText = document.createElement("span");
      rangeText.textContent = `${formatTime(span.startMs)} – ${formatTime(span.endMs)}`;
      rangeRow.append(dot, rangeText);

      const title = document.createElement("p");
      title.className = "cb-tip-title";
      title.textContent = span.title;

      this.tooltipEl.append(rangeRow, title);

      const shortSummary = summarizeOneSentence(span.text);
      if (shortSummary) {
        const desc = document.createElement("p");
        desc.className = "cb-tip-desc";
        desc.textContent = shortSummary;
        this.tooltipEl.appendChild(desc);
      }
    }

    const tipWidth = Math.min(280, Math.max(200, window.innerWidth - 24));
    const pointerX = trackRect.left + ratio * trackRect.width;
    const minLeft = Math.max(12, trackRect.left);
    const maxLeft = Math.min(window.innerWidth - tipWidth - 12, trackRect.right - tipWidth);
    const clampedLeft = maxLeft >= minLeft
      ? Math.max(minLeft, Math.min(maxLeft, pointerX - tipWidth / 2))
      : Math.max(12, Math.min(window.innerWidth - tipWidth - 12, pointerX - tipWidth / 2));

    // Anchor cleanly above the chapter bar in viewport coordinates (paints ABOVE player progress bar!)
    const bottomPx = Math.max(12, window.innerHeight - trackRect.top + 12);
    this.tooltipEl.style.left = Math.round(clampedLeft) + "px";
    this.tooltipEl.style.bottom = Math.round(bottomPx) + "px";
    if (!this.tooltipEl.classList.contains("visible")) {
      window.addEventListener("scroll", this.onWindowScroll, { passive: true, once: true });
    }
    this.tooltipEl.classList.add("visible");
  }

  private hideTooltip() {
    if (this.hoveredIdx >= 0) {
      this.segEls[this.hoveredIdx]?.classList.remove("hovered");
      this.hoveredIdx = -1;
    }
    window.removeEventListener("scroll", this.onWindowScroll);
    this.tooltipEl.classList.remove("visible");
  }

  private syncPlayhead() {
    if (!this.spans.length || !this.playheadEl) return;
    const video = this.callbacks.getVideo();
    const currentMs = video ? Math.round(video.currentTime * 1000) : 0;
    const totalMs = this.spans.at(-1)?.endMs || this.getEffectiveDurationMs() || 1;
    const pct = Math.max(0, Math.min(100, (currentMs / totalMs) * 100));
    this.playheadEl.style.left = pct.toFixed(2) + "%";

    const active = findActiveChapter(this.spans, currentMs);
    for (let i = 0; i < this.spans.length; i += 1) {
      const span = this.spans[i]!;
      const seg = this.segEls[i];
      const fill = this.fillEls[i];
      if (!seg || !fill) continue;
      const spanDur = Math.max(1, span.endMs - span.startMs);
      const fillPct =
        currentMs <= span.startMs
          ? 0
          : currentMs >= span.endMs
            ? 100
            : ((currentMs - span.startMs) / spanDur) * 100;
      fill.style.width = fillPct.toFixed(1) + "%";
      seg.classList.toggle("active", active?.index === span.index);
    }

    if (active && this.activeDotEl && this.activeTitleEl) {
      this.activeDotEl.style.backgroundColor = active.color;
      this.activeTitleEl.textContent = active.title;
    }
  }

  public unmount() {
    this.hideTooltip();
    this.bindVideo(null);
    this.host.remove();
    this.portalHost.remove();
    window.removeEventListener("scroll", this.onWindowScroll);
    this.sourceId = "";
    this.pageUrl = "";
    this.overview = undefined;
    this.spans = [];
  }
}
