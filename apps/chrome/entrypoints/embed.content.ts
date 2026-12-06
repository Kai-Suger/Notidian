import { defineContentScript } from "wxt/utils/define-content-script";
import type { PlayerCommand } from "../adapters/messages";

export default defineContentScript({
  matches: ["https://api.bilibili.com/x/web-interface/nav*", "https://player.bilibili.com/player.html*"],
  allFrames: true,
  main(context) {
    if (window.parent === window) return;
    const query = new URLSearchParams(location.search);
    if (query.get("notidian") !== "1") return;
    const browserOrigin = chrome.runtime.getURL("").replace(/\/$/u, "");

    function postTime(timeMs: number, playing: boolean) {
      window.parent.postMessage({ channel: "notidian-player", timeMs, playing }, browserOrigin);
    }

    const youtubeId = query.get("video");
    if (location.hostname === "api.bilibili.com" && youtubeId && /^[\w-]{11}$/u.test(youtubeId)) {
      const origin = "https://www.youtube-nocookie.com";
      const ccLangRaw = query.get("cc_lang_pref");
      const ccLang = ccLangRaw === "zh-Hans" ? "zh-Hans" : "en";
      const frame = document.createElement("iframe");
      frame.src = origin + "/embed/" + youtubeId + "?enablejsapi=1&rel=0&cc_lang_pref=" + ccLang;
      frame.allow = "autoplay; fullscreen; encrypted-media; picture-in-picture";
      frame.allowFullscreen = true;
      frame.style.cssText = "display:block;border:0;width:100vw;height:100vh";
      document.body.style.cssText = "margin:0;background:#16131c";
      document.body.replaceChildren(frame);
      const send = (event: object) => frame.contentWindow?.postMessage(JSON.stringify(event), origin);
      const subscribe = () => {
        send({ event: "listening", id: "notidian" });
        send({ event: "command", func: "addEventListener", args: ["onStateChange"] });
      };
      frame.addEventListener("load", subscribe);
      context.setTimeout(subscribe, 1_250);
      context.setTimeout(subscribe, 3_000);
      let playing = false;
      context.addEventListener(window, "message", (event) => {
        if (event.source === frame.contentWindow && event.origin === origin) {
          let data = event.data;
          try {
            if (typeof data === "string") data = JSON.parse(data);
          } catch {
            return;
          }
          if (Number.isFinite(data?.info?.playerState)) playing = data.info.playerState === 1;
          if (data?.event === "onStateChange" && Number.isFinite(data?.info)) playing = data.info === 1;
          if (Number.isFinite(data?.info?.currentTime)) postTime(Math.round(data.info.currentTime * 1000), playing);
          return;
        }
        if (event.origin !== browserOrigin || event.source !== window.parent || event.data?.channel !== "notidian-player") return;
        const message = event.data.command as PlayerCommand;
        if (message.kind === "seek" && Number.isFinite(message.value)) {
          send({ event: "command", func: "seekTo", args: [message.value / 1000, true] });
          send({ event: "command", func: "playVideo", args: [] });
        }
        if (message.kind === "rate" && Number.isFinite(message.value)) {
          send({ event: "command", func: "setPlaybackRate", args: [message.value] });
        }
        if (message.kind === "paused") {
          send({ event: "command", func: message.value ? "pauseVideo" : "playVideo", args: [] });
        }
      });
      return;
    }

    let rate: number | undefined;
    const video = () => document.querySelector("video");
    context.setInterval(() => {
      const player = video();
      if (!player || !Number.isFinite(player.currentTime)) return;
      if (rate && player.playbackRate !== rate) player.playbackRate = rate;
      postTime(Math.round(player.currentTime * 1000), !player.paused);
    }, 400);
    context.addEventListener(window, "message", (event) => {
      if (event.origin !== browserOrigin || event.source !== window.parent || event.data?.channel !== "notidian-player") return;
      const player = video();
      const command = event.data.command as PlayerCommand;
      if (command.kind === "rate" && Number.isFinite(command.value)) rate = Math.max(0.25, Math.min(4, command.value));
      if (!player) return;
      if (command.kind === "seek" && Number.isFinite(command.value)) {
        player.currentTime = Math.max(0, command.value / 1000);
        if (player.paused) void player.play().catch(() => undefined);
      }
      if (command.kind === "paused") {
        if (command.value) player.pause();
        else void player.play().catch(() => undefined);
      }
    });
  },
});
