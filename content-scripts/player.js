(function(){function e(e){return e}var t=/^[\w-]{11}$/u,n=/^BV[0-9A-Za-z]{10}$/u;function r(e){let r;try{r=new URL(e.trim())}catch{return null}if(r.protocol!==`https:`||r.username||r.password||r.port)return null;let[i=``,a=``]=r.pathname.split(`/`).filter(Boolean);if([`youtube.com`,`www.youtube.com`,`m.youtube.com`,`music.youtube.com`,`youtu.be`].includes(r.hostname)){let e=r.hostname===`youtu.be`?i:i===`watch`?r.searchParams.get(`v`):[`embed`,`shorts`,`live`].includes(i)?a:null;return e&&t.test(e)?{kind:`youtube`,id:`youtube:`+e,url:`https://www.youtube.com/watch?v=`+e,videoId:e}:null}if([`www.bilibili.com`,`bilibili.com`,`player.bilibili.com`].includes(r.hostname)){let e=i===`video`?a:[`list`,`player.html`].includes(i)?r.searchParams.get(`bvid`):null;if(!e||!n.test(e))return null;let t=Number(r.searchParams.get(`p`)||r.searchParams.get(`page`)||`1`),o=Number.isSafeInteger(t)&&t>0?t:1,s=new URL(`/video/`+e,`https://www.bilibili.com`);return o>1&&s.searchParams.set(`p`,String(o)),{kind:`bilibili`,id:`bilibili:`+e+`:p`+o,url:s.href,videoId:e,page:o}}if(r.hostname===`mp.weixin.qq.com`&&i===`s`){if(/^\/s\/[\w-]+\/?$/u.test(r.pathname))return{kind:`wechat`,id:`wechat:`+a,url:`https://mp.weixin.qq.com/s/`+a};let e=[`__biz`,`mid`,`idx`,`sn`],t=new URL(`https://mp.weixin.qq.com/s`);for(let n of e){let e=r.searchParams.get(n);e&&t.searchParams.set(n,e)}if(e.slice(0,3).every(e=>t.searchParams.has(e)))return{kind:`wechat`,id:`wechat:`+e.slice(0,3).map(e=>encodeURIComponent(t.searchParams.get(e))).join(`:`),url:t.href}}return null}function i(e){let t=Math.floor(Math.max(0,e)/1e3),n=String(t%60).padStart(2,`0`),r=Math.floor(t/60)%60;return t>=3600?[Math.floor(t/3600),String(r).padStart(2,`0`),n].join(`:`):r+`:`+n}var a=Object.freeze([`#3b82f6`]),o=`#3b82f6`;function s(e,t,n=`开场`){if(!e||!e.length)return[];let r=e.map(e=>({title:String(e.title||``).trim(),text:String(e.text||``).trim(),startMs:typeof e.startMs==`number`&&Number.isFinite(e.startMs)?Math.max(0,Math.round(e.startMs)):-1})).filter(e=>e.title.length>0&&e.startMs>=0).sort((e,t)=>e.startMs-t.startMs);if(!r.length)return[];let i=[];for(let e of r){let t=i.at(-1);t&&Math.abs(e.startMs-t.startMs)<1e3?e.text.length>t.text.length&&(i[i.length-1]=e):i.push(e)}let s=i.at(-1).startMs,c=typeof t==`number`&&Number.isFinite(t)&&t>s+1e3?Math.round(t):Math.max(s+6e4,i.length*3e4);i[0].startMs>0&&(i[0].startMs<2e4?i[0]={...i[0],startMs:0}:i.unshift({title:n,text:``,startMs:0,isIntro:!0}));let l=0;return i.map((e,t)=>{let n=Math.min(e.startMs,c),r=i[t+1]?.startMs,s=r===void 0?c:Math.max(n,Math.min(r,c)),u=n/c*100,d=Math.max(.5,(s-n)/c*100),f=e.isIntro?o:a[l++%a.length];return{index:t,title:e.title,text:e.text,startMs:n,endMs:s,startPct:u,widthPct:d,color:f,...e.isIntro?{isIntro:!0}:{}}})}function c(e,t){if(!e.length)return;let n=Math.max(0,t);for(let t=e.length-1;t>=0;--t)if(e[t].startMs<=n)return e[t];return e[0]}function l(e,t=48,n=96){let r=String(e||``).replace(/\s+/gu,` `).trim();if(!r)return``;let i=/[\u3400-\u9fff]/u.test(r),a=(r.match(/^.+?(?:[。！？]|(?:\.\s|[!?]\s)|$)/u)?.[0]??r).trim(),o=i?t:n;return a.length>o&&(a=a.slice(0,o).replace(/[，、；：,;:\s-]+$/u,``)+`…`),a}var u=`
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
`,d=`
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
`;function f(e){if(e===`youtube`)return document.documentElement.hasAttribute(`dark`);let t=document.documentElement.className+` `+(document.body?.className||``);if(/\bdark\b/iu.test(t))return!0;if(document.body){let e=getComputedStyle(document.body).backgroundColor.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/u);if(e){let t=Number(e[1])*.299+Number(e[2])*.587+Number(e[3])*.114;if(t<120)return!0;if(t>180)return!1}}return window.matchMedia?.(`(prefers-color-scheme: dark)`).matches??!1}var p=class{host;shadow;root;portalHost;portalShadow;tooltipEl;callbacks;kind=null;isDark=!1;sourceId=``;pageUrl=``;overview;storedDurationMs=0;showBar=!0;autoGenerate=!1;hasAi=!1;generating=!1;errorText=``;dismissedForSource=new Set;autoTriggeredForSource=new Set;collapsed=!1;spans=[];segEls=[];fillEls=[];playheadEl=null;activeDotEl=null;activeTitleEl=null;hoveredIdx=-1;boundVideo=null;onVideoTime=()=>this.syncPlayhead();onVideoMeta=()=>{this.overview?.chapters?.length&&(this.render(),this.syncPlayhead())};onWindowScroll=()=>this.hideTooltip();constructor(e){this.callbacks=e,this.host=document.createElement(`div`),this.host.className=`notidian-chapter-host`,this.shadow=this.host.attachShadow({mode:`open`});let t=document.createElement(`style`);t.textContent=u,this.root=document.createElement(`div`),this.root.className=`cb-root`,this.shadow.append(t,this.root),this.portalHost=document.createElement(`div`),this.portalHost.className=`notidian-chapter-tooltip-portal`,this.portalShadow=this.portalHost.attachShadow({mode:`open`});let n=document.createElement(`style`);n.textContent=d,this.tooltipEl=document.createElement(`div`),this.tooltipEl.className=`cb-tooltip`,this.portalShadow.append(n,this.tooltipEl)}ensurePortalMounted(){let e=document.documentElement||document.body;e&&this.portalHost.parentElement!==e&&e.appendChild(this.portalHost)}getEffectiveDurationMs(){let e=this.callbacks.getVideo();return e&&Number.isFinite(e.duration)&&e.duration>1?Math.round(e.duration*1e3):this.storedDurationMs}bindVideo(e){this.boundVideo!==e&&(this.boundVideo&&(this.boundVideo.removeEventListener(`timeupdate`,this.onVideoTime),this.boundVideo.removeEventListener(`seeked`,this.onVideoTime),this.boundVideo.removeEventListener(`loadedmetadata`,this.onVideoMeta),this.boundVideo.removeEventListener(`durationchange`,this.onVideoMeta)),this.boundVideo=e,e&&(e.addEventListener(`timeupdate`,this.onVideoTime,{passive:!0}),e.addEventListener(`seeked`,this.onVideoTime,{passive:!0}),e.addEventListener(`loadedmetadata`,this.onVideoMeta,{passive:!0}),e.addEventListener(`durationchange`,this.onVideoMeta,{passive:!0})))}findMountAnchor(e){if(e===`bilibili`){let e=document.querySelector(`#playerWrap`)??document.querySelector(`#bilibili-player`);return e?.parentElement?{parent:e.parentElement,before:e.nextElementSibling}:null}let t=document.querySelector(`#below`);if(t)return{parent:t,before:t.firstElementChild};let n=document.querySelector(`#above-the-fold`);if(n?.parentElement)return{parent:n.parentElement,before:n};let r=document.querySelector(`#player-full-bleed-container, #player-container-outer, #player, .player-container`);return r?.parentElement?{parent:r.parentElement,before:r.nextElementSibling}:null}reconcile(e,t,n){if(!e||!t){this.unmount();return}let r=this.sourceId!==t;if(this.kind=e,this.pageUrl=n,this.bindVideo(this.callbacks.getVideo()),r&&(this.sourceId=t,this.overview=void 0,this.storedDurationMs=0,this.generating=!1,this.errorText=``,this.hideTooltip(),this.fetchState(n,t)),!this.showBar||this.dismissedForSource.has(t)){this.hideTooltip(),this.host.remove();return}let i=this.findMountAnchor(e);i&&((this.host.parentElement!==i.parent||this.host.nextElementSibling!==i.before)&&i.parent.insertBefore(this.host,i.before),this.isDark=f(e),this.root.classList.toggle(`dark`,this.isDark),this.tooltipEl.classList.toggle(`dark`,this.isDark),(r||!this.root.hasChildNodes())&&this.render(),this.syncPlayhead())}applyUpdate(e){e.showBar!==void 0&&(this.showBar=e.showBar,!this.showBar)?(this.hideTooltip(),this.host.remove()):e.sourceId&&e.sourceId===this.sourceId&&(this.overview=e.overview,e.durationMs&&e.durationMs>0&&(this.storedDurationMs=e.durationMs),this.generating=!1,this.errorText=``,this.dismissedForSource.delete(e.sourceId),this.render(),this.syncPlayhead())}async fetchState(e,t){try{let n=await chrome.runtime.sendMessage({kind:`get-video-chapters`,url:e});if(this.sourceId!==t||!n?.data)return;let r=n.data;if(this.showBar=r.showBar,this.autoGenerate=r.autoGenerate,this.hasAi=r.hasAi,this.overview=r.overview,this.generating=r.generating,r.accent&&/^#[0-9a-f]{6}$/iu.test(r.accent)&&(document.documentElement.style.setProperty(`--notidian-accent`,r.accent),this.root.style.setProperty(`--cb-accent`,r.accent)),r.durationMs&&r.durationMs>0&&(this.storedDurationMs=r.durationMs),!this.showBar){this.hideTooltip(),this.host.remove();return}this.render(),this.syncPlayhead(),!this.overview?.chapters?.length&&this.autoGenerate&&this.hasAi&&!this.generating&&!this.autoTriggeredForSource.has(t)&&(this.autoTriggeredForSource.add(t),this.triggerGenerate())}catch{}}async triggerGenerate(){if(this.generating||!this.pageUrl||!this.sourceId)return;let e=this.sourceId;this.generating=!0,this.errorText=``,this.render();try{let t=await chrome.runtime.sendMessage({kind:`generate-video-chapters`,url:this.pageUrl});if(this.sourceId!==e)return;t?.data?.overview?.chapters?.length?(this.overview=t.data.overview,t.data.durationMs&&(this.storedDurationMs=t.data.durationMs),this.generating=!1,this.errorText=``):(this.generating=!1,this.errorText=t?.error||(this.callbacks.isZh()?`未能生成章节概览`:`Failed to generate chapters`))}catch(t){if(this.sourceId!==e)return;this.generating=!1,this.errorText=t instanceof Error?t.message:this.callbacks.isZh()?`生成失败`:`Generation failed`}this.render(),this.syncPlayhead()}render(){let e=this.callbacks.isZh();this.hideTooltip(),this.root.classList.toggle(`collapsed`,this.collapsed&&!!this.overview?.chapters?.length),this.root.innerHTML=``,this.segEls=[],this.fillEls=[],this.playheadEl=null,this.activeDotEl=null,this.activeTitleEl=null;let t=this.overview?.chapters??[];if(!t.length){this.renderEmptyOrLoading(e);return}let n=this.getEffectiveDurationMs();if(this.spans=s(t,n,e?`开场`:`Intro`),!this.spans.length){this.renderEmptyOrLoading(e);return}let r=document.createElement(`div`);r.className=`cb-head`;let i=document.createElement(`div`);i.className=`cb-current`;let a=document.createElement(`span`);a.className=`cb-dot`;let o=document.createElement(`span`);o.className=`cb-title`;let c=document.createElement(`span`);c.className=`cb-count`;let l=this.spans.filter(e=>!e.isIntro).length||this.spans.length;c.textContent=e?`${l} 章节`:`${l} chapters`,i.append(a,o,c),this.activeDotEl=a,this.activeTitleEl=o,r.appendChild(i),this.root.appendChild(r);let u=document.createElement(`div`);u.className=`cb-track-wrap`;let d=document.createElement(`div`);d.className=`cb-track`;for(let e=0;e<this.spans.length;e+=1){let t=this.spans[e],n=document.createElement(`div`);n.className=`cb-seg`,n.style.flexGrow=String(Math.max(.5,t.widthPct)),n.style.flexBasis=`0%`;let r=document.createElement(`div`);r.className=`cb-seg-bg`,r.style.backgroundColor=t.color;let i=document.createElement(`div`);i.className=`cb-seg-fill`,i.style.backgroundColor=t.color,n.append(r,i),d.appendChild(n),this.segEls.push(n),this.fillEls.push(i)}let f=document.createElement(`div`);f.className=`cb-playhead`,d.appendChild(f),this.playheadEl=f;let p=e=>{let t=d.getBoundingClientRect();if(t.width<=0)return null;let n=Math.max(0,Math.min(1,(e-t.left)/t.width)),r=this.spans.at(-1)?.endMs??this.getEffectiveDurationMs(),i=Math.round(n*r),a=this.spans.length-1;for(let e=0;e<this.spans.length;e+=1)if(i<this.spans[e].endMs||e===this.spans.length-1){a=e;break}return{ratio:n,targetMs:i,spanIdx:a,rect:t}};u.addEventListener(`pointermove`,e=>{let t=p(e.clientX);t&&this.showTooltip(t.spanIdx,t.ratio,t.rect)}),u.addEventListener(`pointerleave`,()=>{this.hideTooltip()}),u.addEventListener(`click`,e=>{let t=p(e.clientX);if(!t)return;let n=this.callbacks.getVideo();n&&(n.currentTime=Math.max(0,t.targetMs/1e3),n.paused&&n.play().catch(()=>void 0)),this.collapsed&&(this.collapsed=!1,this.render()),this.syncPlayhead()}),u.appendChild(d),this.root.appendChild(u)}renderEmptyOrLoading(e){let t=document.createElement(`div`);t.className=`cb-empty`;let n=document.createElement(`div`);n.className=`cb-empty-left`;let r=document.createElement(`span`);r.className=`cb-spark`;let i=document.createElement(`span`);i.className=`cb-empty-label`,i.textContent=e?`章节概览`:`Chapter Timeline`;let a=document.createElement(`span`);this.errorText?(a.className=`cb-error`,a.textContent=this.errorText):this.generating?(a.className=`cb-empty-hint`,a.textContent=e?`正在分析字幕并生成多色章节进度条…`:`Analyzing transcript and building chapter timeline…`):(a.className=`cb-empty-hint`,a.textContent=e?`生成后可在视频下方按色块预览章节内容并点击跳转`:`Generate colored chapter segments below the video with hover summaries`),n.append(r,i,a);let o=document.createElement(`div`);o.className=`cb-actions`;let s=document.createElement(`button`);s.type=`button`,s.className=`cb-btn primary`,s.disabled=this.generating,s.textContent=this.generating?e?`生成中…`:`Generating…`:this.errorText?e?`重试`:`Retry`:e?`生成章节进度条`:`Generate Chapters`,s.addEventListener(`click`,()=>{this.triggerGenerate()});let c=document.createElement(`button`);if(c.type=`button`,c.className=`cb-btn`,c.textContent=`×`,c.title=e?`本视频暂时隐藏`:`Hide for this video`,c.addEventListener(`click`,()=>{this.sourceId&&this.dismissedForSource.add(this.sourceId),this.hideTooltip(),this.host.remove()}),o.append(s,c),t.append(n,o),this.root.appendChild(t),this.generating){let e=document.createElement(`div`);e.className=`cb-shimmer`,this.root.appendChild(e)}}showTooltip(e,t,n){let r=this.spans[e];if(!r)return;if(this.ensurePortalMounted(),this.tooltipEl.classList.toggle(`dark`,this.isDark),this.hoveredIdx!==e){this.hoveredIdx>=0&&this.segEls[this.hoveredIdx]?.classList.remove(`hovered`),this.hoveredIdx=e,this.segEls[e]?.classList.add(`hovered`),this.tooltipEl.innerHTML=``;let t=document.createElement(`div`);t.className=`cb-tip-range`;let n=document.createElement(`span`);n.className=`cb-tip-dot`,n.style.backgroundColor=r.color;let a=document.createElement(`span`);a.textContent=`${i(r.startMs)} – ${i(r.endMs)}`,t.append(n,a);let o=document.createElement(`p`);o.className=`cb-tip-title`,o.textContent=r.title,this.tooltipEl.append(t,o);let s=l(r.text);if(s){let e=document.createElement(`p`);e.className=`cb-tip-desc`,e.textContent=s,this.tooltipEl.appendChild(e)}}let a=Math.min(280,Math.max(200,window.innerWidth-24)),o=n.left+t*n.width,s=Math.max(12,n.left),c=Math.min(window.innerWidth-a-12,n.right-a),u=c>=s?Math.max(s,Math.min(c,o-a/2)):Math.max(12,Math.min(window.innerWidth-a-12,o-a/2)),d=Math.max(12,window.innerHeight-n.top+12);this.tooltipEl.style.left=Math.round(u)+`px`,this.tooltipEl.style.bottom=Math.round(d)+`px`,this.tooltipEl.classList.contains(`visible`)||window.addEventListener(`scroll`,this.onWindowScroll,{passive:!0,once:!0}),this.tooltipEl.classList.add(`visible`)}hideTooltip(){this.hoveredIdx>=0&&(this.segEls[this.hoveredIdx]?.classList.remove(`hovered`),this.hoveredIdx=-1),window.removeEventListener(`scroll`,this.onWindowScroll),this.tooltipEl.classList.remove(`visible`)}syncPlayhead(){if(!this.spans.length||!this.playheadEl)return;let e=this.callbacks.getVideo(),t=e?Math.round(e.currentTime*1e3):0,n=this.spans.at(-1)?.endMs||this.getEffectiveDurationMs()||1,r=Math.max(0,Math.min(100,t/n*100));this.playheadEl.style.left=r.toFixed(2)+`%`;let i=c(this.spans,t);for(let e=0;e<this.spans.length;e+=1){let n=this.spans[e],r=this.segEls[e],a=this.fillEls[e];if(!r||!a)continue;let o=Math.max(1,n.endMs-n.startMs),s=t<=n.startMs?0:t>=n.endMs?100:(t-n.startMs)/o*100;a.style.width=s.toFixed(1)+`%`,r.classList.toggle(`active`,i?.index===n.index)}i&&this.activeDotEl&&this.activeTitleEl&&(this.activeDotEl.style.backgroundColor=i.color,this.activeTitleEl.textContent=i.title)}unmount(){this.hideTooltip(),this.bindVideo(null),this.host.remove(),this.portalHost.remove(),window.removeEventListener(`scroll`,this.onWindowScroll),this.sourceId=``,this.pageUrl=``,this.overview=void 0,this.spans=[]}};function m(){let e=(document.documentElement.lang||``).toLowerCase();return e.startsWith(`zh`)?!0:!e.startsWith(`en`)&&/^zh\b/iu.test(navigator.language)}function h(e){if(!(e instanceof HTMLElement))return!1;let t=getComputedStyle(e);if(t.display===`none`||t.visibility===`hidden`)return!1;let n=e.getBoundingClientRect();return n.width>0&&n.height>0}var g=e({cssInjectionMode:`manifest`,matches:[`https://www.youtube.com/*`,`https://m.youtube.com/*`,`https://music.youtube.com/*`,`https://www.bilibili.com/video/*`,`https://www.bilibili.com/list/*`,`https://mp.weixin.qq.com/s*`],main(e){function t(){if(r(location.href))return location.href;if(location.hostname!==`www.bilibili.com`||!location.pathname.startsWith(`/list/`))return``;let e=document.querySelector(`meta[property="og:url"]`)?.content;return e&&r(e)?.kind===`bilibili`?e:``}let n=()=>document.querySelector(location.hostname.endsWith(`youtube.com`)?`#movie_player video.html5-main-video, #shorts-player video.html5-main-video, video.html5-main-video, video`:`#bilibili-player video, bwp-video video, video`),a=e=>document.querySelector(e)?.textContent?.trim()??``,o=()=>{let e=n(),i=t(),o=r(i)?.kind;return{url:i,title:{bilibili:()=>a(`h1.video-title, h1`),youtube:()=>a(`ytd-watch-metadata h1, #title h1`),wechat:()=>a(`#activity-name`)}[o??`youtube`]()||document.title,author:{bilibili:()=>a(`.up-name, .up-info a`),youtube:()=>a(`ytd-watch-metadata #channel-name a, #owner #channel-name a, ytd-channel-name`),wechat:()=>a(`#js_name`)}[o??`youtube`](),timeMs:e?Math.round(e.currentTime*1e3):0,durationMs:e&&Number.isFinite(e.duration)?Math.round(e.duration*1e3):0,playing:e?!e.paused:!1}},s=new p({getVideo:n,getUrl:t,isZh:m,openPanel:()=>{chrome.runtime.sendMessage({kind:`open-panel`}).catch(()=>void 0)}});async function c(e){let t=n();if(!t)return{error:`未找到正在播放的视频`};typeof e==`number`&&Number.isFinite(e)&&Math.abs(t.currentTime*1e3-e)>4e3&&await new Promise(n=>{let r=!1,i=()=>{r||(r=!0,t.removeEventListener(`seeked`,a),clearTimeout(o),requestAnimationFrame(()=>requestAnimationFrame(()=>n())))},a=()=>i(),o=setTimeout(i,1400);t.addEventListener(`seeked`,a,{once:!0}),t.currentTime=Math.max(0,e/1e3)});let r=Math.round(t.currentTime*1e3),i=t.videoWidth,a=t.videoHeight;if(i>0&&a>0)try{let e=i>960?960/i:1,n=document.createElement(`canvas`);n.width=Math.max(1,Math.round(i*e)),n.height=Math.max(1,Math.round(a*e));let o=n.getContext(`2d`);if(o){o.drawImage(t,0,0,n.width,n.height);let e=n.toDataURL(`image/jpeg`,.84);if(e&&e.startsWith(`data:image/`))return{dataUrl:e,timeMs:r}}}catch{}let o=t.getBoundingClientRect();return o.width>0&&o.height>0?{fallbackRect:{x:o.left,y:o.top,width:o.width,height:o.height,dpr:window.devicePixelRatio||1},timeMs:r}:{error:`视频画面尚未加载完成，请稍后重试`}}chrome.runtime.onMessage.addListener(function(e,t,r){if(t.id!==chrome.runtime.id||!e||typeof e!=`object`)return;if(e.kind===`chapters-updated`){s.applyUpdate(e),r(!0);return}if(e.kind===`capture-frame`)return c(e.seekMs).then(e=>r(e),()=>r({error:`截图失败`})),!0;if(e.kind===`inspect`){r(o());return}let i=n();i?(e.kind===`seek`&&Number.isFinite(e.value)&&(i.currentTime=Math.max(0,e.value/1e3),i.paused&&i.play().catch(()=>void 0)),e.kind===`rate`&&Number.isFinite(e.value)&&(i.playbackRate=Math.max(.25,Math.min(4,e.value))),e.kind===`paused`&&(e.value?i.pause():i.play().catch(()=>void 0)),r(!0)):r(!1)});let l=document.createElement(`button`);l.type=`button`,l.className=`notidian-page-button`,l.addEventListener(`click`,()=>{chrome.runtime.sendMessage({kind:`open-panel`}).catch(()=>void 0)});function u(e){let t=m(),n=e===`wechat`?t?`阅读笔记`:`Read & Note`:t?`摘要`:`Summary`;l.title=t?`打开 Notidian 侧边栏`:`Open Notidian side panel`,l.className=`notidian-page-button `+(e===`youtube`?`notidian-yt-button`:e===`bilibili`?`notidian-bili-button`:`notidian-wx-button`),l.dataset.label!==n&&(l.dataset.label=n,l.innerHTML=`<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M3 5.5A1.5 1.5 0 0 1 4.5 4H8l1.6 1.8h5.9A1.5 1.5 0 0 1 17 7.3v7.2a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 14.5v-9Z" stroke="currentColor" stroke-width="1.5"/><path d="M10 8.2l.65 1.75 1.75.65-1.75.65-.65 1.75-.65-1.75-1.75-.65 1.75-.65.65-1.75Z" fill="currentColor"/></svg><span>`+n+`</span>`)}let d=document.createElement(`button`);d.type=`button`,d.className=`notidian-note-pill`;let f=!1,g;function _(e){let t=m();d.disabled=e===`busy`,d.classList.toggle(`saved`,e===`saved`),d.classList.toggle(`busy`,e===`busy`);let n=e===`busy`?t?`识别中…`:`Saving…`:e===`saved`?t?`已添加`:`Saved`:t?`笔记`:`Note`;d.title=t?`自动识别当前播放字幕并添加到笔记（按 N 可手动批注）`:`Save current subtitle to Notes (press N to add comment)`,d.dataset.label!==n&&(d.dataset.label=n,d.innerHTML=`<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M13.8 3.6a1.8 1.8 0 0 1 2.6 2.6L8.2 14.4 4.5 15.5l1.1-3.7 8.2-8.2Z" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg><span>`+n+`</span>`)}async function v(){if(f)return;let e=n(),i=t();if(!e||!r(i))return;let a=m(),o=Math.round(e.currentTime*1e3);f=!0,clearTimeout(g),_(`busy`);try{let e=await chrome.runtime.sendMessage({kind:`quick-note`,url:i,timeMs:o});e?.data?.saved?(_(`saved`),S(a?`已识别字幕并添加到笔记`:`Subtitle added to Notes`,e.data.timestampedUrl),g=setTimeout(()=>_(`idle`),1600)):(_(`idle`),S(e?.error||(a?`未能获取当前视频字幕`:`Unable to read video captions`)))}catch{_(`idle`),S(a?`添加笔记失败`:`Failed to save note`)}finally{f=!1}}d.addEventListener(`click`,e=>{e.stopPropagation(),v()});let y=null,b=null,x;function S(e,t){b?.remove(),clearTimeout(x);let n=m(),r=document.createElement(`div`);r.className=`notidian-toast`;let i=document.createElement(`span`);if(i.textContent=e,r.appendChild(i),t){let e=document.createElement(`button`);e.type=`button`,e.className=`notidian-toast-copy`,e.textContent=n?`复制链接`:`Copy link`,e.addEventListener(`click`,()=>{navigator.clipboard.writeText(t).then(()=>{e.textContent=n?`已复制`:`Copied`})}),r.appendChild(e)}document.body.appendChild(r),b=r,x=setTimeout(()=>{r.remove(),b===r&&(b=null)},4e3)}async function C(){let e=n(),a=t();if(!e||!r(a))return;let o=m(),s=Math.round(e.currentTime*1e3),c=!e.paused;c&&e.pause(),y?.remove();let l=document.createElement(`div`);l.className=`notidian-composer`;let u=document.createElement(`div`);u.className=`notidian-composer-head`;let f=document.createElement(`span`);f.textContent=o?`保存时间戳笔记`:`Save timestamp note`;let p=document.createElement(`span`);p.className=`notidian-composer-time`,p.textContent=i(Math.max(0,s-3e3)),u.append(f,p);let h=document.createElement(`textarea`);h.rows=3,h.placeholder=o?`正在提取并整理该时间点字幕…`:`Extracting & polishing caption around this moment…`;let g=document.createElement(`textarea`);g.rows=2,g.placeholder=o?`添加个人批注（可选，Enter 保存）`:`Add a comment (optional, Enter to save)`;let _=document.createElement(`div`);_.className=`notidian-composer-actions`;let v=document.createElement(`button`);v.type=`button`,v.className=`notidian-composer-btn`,v.textContent=o?`取消`:`Cancel`;let b=document.createElement(`button`);b.type=`button`,b.className=`notidian-composer-btn`,b.textContent=o?`复制链接`:`Copy link`;let x=document.createElement(`button`);x.type=`button`,x.className=`notidian-composer-btn primary`,x.textContent=o?`保存`:`Save`,_.append(v,b,x),l.append(u,h,g,_),document.body.appendChild(l),y=l,g.focus();let C={sourceId:``,text:``,startMs:Math.max(0,s-3e3),timestampedUrl:a},w=()=>{l.remove(),y===l&&(y=null),c&&e.play().catch(()=>void 0)};v.addEventListener(`click`,w),b.addEventListener(`click`,()=>{navigator.clipboard.writeText(C.timestampedUrl).then(()=>{b.textContent=o?`已复制`:`Copied`})});let T=async()=>{x.disabled=!0;try{let e=await chrome.runtime.sendMessage({kind:`commit-note`,text:h.value.trim()||C.text||(o?`播放笔记`:`Video note`),annotation:g.value.trim()||void 0,startMs:C.startMs,segmentId:C.segmentId});w(),e?.data?.saved?(d.classList.add(`saved`),setTimeout(()=>d.classList.remove(`saved`),1500),S(o?`笔记已保存`:`Note saved`,e.data.timestampedUrl)):S(e?.error||(o?`请先打开侧边栏加载字幕`:`Open side panel to load captions first`))}catch{w(),S(o?`保存失败`:`Save failed`)}};x.addEventListener(`click`,()=>{T()}),l.addEventListener(`keydown`,e=>{e.key===`Escape`?(e.preventDefault(),w()):e.key===`Enter`&&!e.shiftKey&&!e.isComposing&&e.target===g&&(e.preventDefault(),T())});try{let e=await chrome.runtime.sendMessage({kind:`draft-note`,timeMs:s});e?.data&&(C=e.data,p.textContent=i(C.startMs),h.value.trim()||(h.value=C.text)),h.placeholder=o?`输入笔记内容…`:`Write note text…`}catch{h.placeholder=o?`输入笔记内容…`:`Write note text…`}}let w=location.hostname!==`www.bilibili.com`,T=!1;function E(){w||T||document.readyState===`complete`&&n()&&(T=!0,e.setTimeout(()=>{w=!0,k()},1200))}function D(){return[...document.querySelectorAll(`ytd-watch-metadata #actions #top-level-buttons-computed`),...document.querySelectorAll(`ytd-watch-metadata #top-level-buttons-computed`),...document.querySelectorAll(`ytd-watch-metadata #actions #flexible-item-buttons`),...document.querySelectorAll(`#actions-inner #menu`),...document.querySelectorAll(`ytd-watch-metadata #actions-inner`),...document.querySelectorAll(`ytd-watch-metadata #owner`),...document.querySelectorAll(`#above-the-fold #top-row`),...document.querySelectorAll(`.slim-video-action-bar-actions`)].find(h)??null}function O(e){let t=document.querySelector(e===`youtube`?`#movie_player, #shorts-player, .html5-video-player`:`.bpx-player-video-area, #bilibili-player`);t?(!f&&!d.classList.contains(`saved`)&&_(`idle`),d.parentElement!==t&&(getComputedStyle(t).position===`static`&&(t.style.position=`relative`),t.appendChild(d))):d.remove()}let k=()=>{let e=t(),n=r(e),i=n?.kind;if(!i||!n){l.remove(),d.remove(),s.unmount();return}if(i===`bilibili`&&(E(),!w))return;u(i);let a=null;a=i===`youtube`?D():i===`bilibili`?document.querySelector(`.video-toolbar-left, .video-toolbar-container`):document.querySelector(`#meta_content`),a&&l.parentElement!==a&&a.prepend(l),i===`youtube`||i===`bilibili`?(O(i),s.reconcile(i,n.id,e)):(d.remove(),s.unmount())},A,j=()=>{clearTimeout(A),A=setTimeout(k,180)},M=new MutationObserver(j);document.body&&M.observe(document.body,{childList:!0,subtree:!0}),e.addEventListener(window,`resize`,j),e.addEventListener(window,`load`,j),e.addEventListener(window,`yt-navigate-finish`,()=>{l.remove(),d.remove(),y?.remove(),s.unmount(),j()}),e.addEventListener(window,`yt-page-data-updated`,j),e.addEventListener(window,`popstate`,j),k(),e.setInterval(k,1200),e.addEventListener(document,`keydown`,e=>{e.key.toLowerCase()!==`n`||e.repeat||e.altKey||e.ctrlKey||e.metaKey||e.composedPath().some(e=>e instanceof HTMLElement&&(e.isContentEditable||e.matches(`input, textarea, select`)))||n()&&r(t())&&(e.preventDefault(),C())}),e.onInvalidated(()=>{M.disconnect(),clearTimeout(A),clearTimeout(g),clearTimeout(x),s.unmount(),l.remove(),d.remove(),y?.remove(),b?.remove()})}}),_={debug:(...e)=>([...e],void 0),log:(...e)=>([...e],void 0),warn:(...e)=>([...e],void 0),error:(...e)=>([...e],void 0)},v=globalThis.browser?.runtime?.id?globalThis.browser:globalThis.chrome,y=class e extends Event{static EVENT_NAME=b(`wxt:locationchange`);constructor(t,n){super(e.EVENT_NAME,{}),this.newUrl=t,this.oldUrl=n}};function b(e){return`${v?.runtime?.id}:player:${e}`}var x=typeof globalThis.navigation?.addEventListener==`function`;function S(e){let t,n=!1;return{run(){n||(n=!0,t=new URL(location.href),x?globalThis.navigation.addEventListener(`navigate`,e=>{let n=new URL(e.destination.url);n.href!==t.href&&(window.dispatchEvent(new y(n,t)),t=n)},{signal:e.signal}):e.setInterval(()=>{let e=new URL(location.href);e.href!==t.href&&(window.dispatchEvent(new y(e,t)),t=e)},1e3))}}}var C=class e{static SCRIPT_STARTED_MESSAGE_TYPE=b(`wxt:content-script-started`);id;abortController;locationWatcher=S(this);constructor(e,t){this.contentScriptName=e,this.options=t,this.id=Math.random().toString(36).slice(2),this.abortController=new AbortController,this.stopOldScripts(),this.listenForNewerScripts()}get signal(){return this.abortController.signal}abort(e){return this.abortController.abort(e)}get isInvalid(){return v.runtime?.id??this.notifyInvalidated(),this.signal.aborted}get isValid(){return!this.isInvalid}onInvalidated(e){return this.signal.addEventListener(`abort`,e),()=>this.signal.removeEventListener(`abort`,e)}block(){return new Promise(()=>{})}setInterval(e,t){let n=setInterval(()=>{this.isValid&&e()},t);return this.onInvalidated(()=>clearInterval(n)),n}setTimeout(e,t){let n=setTimeout(()=>{this.isValid&&e()},t);return this.onInvalidated(()=>clearTimeout(n)),n}requestAnimationFrame(e){let t=requestAnimationFrame((...t)=>{this.isValid&&e(...t)});return this.onInvalidated(()=>cancelAnimationFrame(t)),t}requestIdleCallback(e,t){let n=requestIdleCallback((...t)=>{this.signal.aborted||e(...t)},t);return this.onInvalidated(()=>cancelIdleCallback(n)),n}addEventListener(e,t,n,r){t===`wxt:locationchange`&&this.isValid&&this.locationWatcher.run(),e.addEventListener?.(t.startsWith(`wxt:`)?b(t):t,n,{...r,signal:this.signal})}notifyInvalidated(){this.abort(`Content script context invalidated`),_.debug(`Content script "${this.contentScriptName}" context invalidated`)}stopOldScripts(){document.dispatchEvent(new CustomEvent(e.SCRIPT_STARTED_MESSAGE_TYPE,{detail:{contentScriptName:this.contentScriptName,messageId:this.id}})),this.options?.noScriptStartedPostMessage||window.postMessage({type:e.SCRIPT_STARTED_MESSAGE_TYPE,contentScriptName:this.contentScriptName,messageId:this.id},`*`)}verifyScriptStartedEvent(e){let t=e.detail?.contentScriptName===this.contentScriptName,n=e.detail?.messageId===this.id;return t&&!n}listenForNewerScripts(){let t=e=>{e instanceof CustomEvent&&this.verifyScriptStartedEvent(e)&&this.notifyInvalidated()};document.addEventListener(e.SCRIPT_STARTED_MESSAGE_TYPE,t),this.onInvalidated(()=>document.removeEventListener(e.SCRIPT_STARTED_MESSAGE_TYPE,t))}},w={debug:(...e)=>([...e],void 0),log:(...e)=>([...e],void 0),warn:(...e)=>([...e],void 0),error:(...e)=>([...e],void 0)};return(async()=>{try{let{main:e,...t}=g;return await e(new C(`player`,t))}catch(e){throw w.error(`The content script "player" crashed on startup!`,e),e}})()})();