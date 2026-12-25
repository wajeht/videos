<script setup lang="ts">
import { appVersion } from "@/app-version.js";
</script>

<template>
  <footer class="text-center">
    © 2026 · Made with ❤️ by
    <a
      class="underline-offset-4 hover:underline"
      href="https://github.com/wajeht"
      target="_blank"
      rel="noreferrer"
      aria-label="App author on GitHub (opens in a new tab)"
      >@wajeht</a
    >
    .
    <a
      class="underline-offset-4 hover:underline"
      :href="`https://github.com/wajeht/videos/releases/tag/v${appVersion}`"
      target="_blank"
      rel="noreferrer"
      :aria-label="`View release v${appVersion} on GitHub (opens in a new tab)`"
      >v{{ appVersion }}
    </a>
  </footer>
</template>
