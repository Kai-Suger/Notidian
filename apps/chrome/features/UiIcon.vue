<script setup lang="ts">
defineProps<{ name: string }>();

const paths: Record<string, string> = {
  reader: "M3 5h5a4 4 0 0 1 4 4v11a4 4 0 0 0-4-3H3z M21 5h-5a4 4 0 0 0-4 4v11a4 4 0 0 1 4-3h5z",
  settings: "m9 4 1-2h4l1 2 2 1 2 .2 2 3.5-1 2v2.6l1 2-2 3.5-2 .2-2 1-1 2h-4l-1-2-2-1-2-.2-2-3.5 1-2v-2.6l-1-2 2-3.5L7 5z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  chevron: "m6 9 6 6 6-6",
  share: "M12 15V3m-4 4 4-4 4 4 M4 13v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6",
  more: "M5 12h.01 M12 12h.01 M19 12h.01",
  arrow: "M7 17 17 7M8 7h9v9",
  general: "M4 6h16M4 12h16M4 18h16 M9 4v4m6 2v4m-6 2v4",
  models: "m11 3 2.1 5.9L19 11l-5.9 2.1L11 19l-2.1-5.9L3 11l5.9-2.1z M19 15v6m-3-3h6",
  sync: "M8 7h12l-3-3m3 3-3 3M16 17H4l3 3m-3-3 3-3",
  templates: "M6 3h8l4 4v14H6z M14 3v5h4 M9 12h6m-6 4h6",
  prompts: "M4 5h16v11H9l-5 4z M8 9h8m-8 3h5",
  backup: "M4 4h16v4H4z M6 8v12h12V8 M10 12h4",
  docs: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20 M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z",
  highlighter: "m9 11-6 6v3h9l3-3 M22 12l-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4",
  font: "M4 20 9 6l5 14 M6 15h6 M16 13c0-1.7 1.3-3 3-3s3 1.3 3 3v7 M22 16h-4a2 2 0 0 0 0 4h4",
  speaker: "M11 5 6 9H2v6h4l5 4V5z M15.5 8.5a5 5 0 0 1 0 7 M19 5a10 10 0 0 1 0 14",
  copy: "M9 9h11v11H9z M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1",
  play: "M6 4l14 8-14 8V4z",
  reset: "M3 12a9 9 0 1 0 3-6.7L3 8 M3 3v5h5",
  download: "M12 3v12m0 0-4-4m4 4 4-4 M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2",
  camera: "M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  sendUp: "M5 18h5a5 5 0 0 0 5-5V5 M11 9l4-4 4 4",
};
</script>

<template>
  <svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" :stroke-width="name === 'more' ? 3 : 1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path :d="paths[name]" />
  </svg>
</template>
