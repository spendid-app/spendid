<script setup lang="ts">
  import { useData } from "vitepress";
  import { computed } from "vue";

  const ENGLISH_TEXT = "spendid is at an early stage: some features are still missing. Back up your data.";

  /** Texts of the other locales, by their key in the configuration of the site. */
  const TRANSLATIONS: Record<string, string> = {
    fr: "spendid en est à ses débuts : des fonctions manquent encore. Sauvegardez vos données.",
  };

  const { localeIndex } = useData();
  const text = computed(() => TRANSLATIONS[localeIndex.value] ?? ENGLISH_TEXT);
</script>

<template>
  <div class="status-banner" role="note">{{ text }}</div>
</template>

<style scoped>
  /* The theme places what is fixed or sticky (navigation, sidebar, outline) below --vp-layout-top-height. */
  .status-banner {
    position: fixed;
    inset: 0 0 auto;
    z-index: var(--vp-z-index-layout-top);
    display: flex;
    align-items: center;
    justify-content: center;
    height: var(--vp-layout-top-height);
    padding: 0 1rem;
    background-color: #b91c1c;
    color: #fff;
    font-size: 0.8125rem;
    font-weight: 500;
    line-height: 1.25rem;
    text-align: center;
  }

  @media (min-width: 640px) {
    .status-banner {
      font-size: 0.875rem;
    }
  }
</style>
