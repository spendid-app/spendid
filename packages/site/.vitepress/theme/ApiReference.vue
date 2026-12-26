<script setup lang="ts">
  import { ApiReference } from "@scalar/api-reference";
  import scalarStyle from "@scalar/api-reference/style.css?inline";
  import { useData } from "vitepress";
  import { computed, onBeforeUnmount, onMounted } from "vue";
  import openApi from "../../../client/openapi.json";
  import StatusBanner from "./StatusBanner.vue";

  /** Example address of an instance: the document names no server, since each instance has its own. */
  const EXAMPLE_API_URL = "https://spendid.example.org/v1";

  const { isDark } = useData();

  // The style of Scalar ships with this component rather than in the stylesheet of every page, and leaves with it.
  const styleElement = document.createElement("style");
  styleElement.textContent = scalarStyle;
  onMounted(() => document.head.append(styleElement));
  onBeforeUnmount(() => styleElement.remove());

  const content = {
    ...openApi,
    servers: [
      {
        url: EXAMPLE_API_URL,
      },
    ],
  };

  // The site calls no third party: every Scalar feature that reaches a service of Scalar or sends a request is off.
  const configuration = computed(() => ({
    content,
    telemetry: false,
    withDefaultFonts: false,
    agent: {
      disabled: true,
    },
    mcp: {
      disabled: true,
    },
    showDeveloperTools: "never" as const,
    hideTestRequestButton: true,
    hideClientButton: true,
    hideDarkModeToggle: true,
    forceDarkModeState: isDark.value ? ("dark" as const) : ("light" as const),
  }));
</script>

<template>
  <!-- The router of VitePress leaves the links under .vp-raw to their own handler: Scalar's sidebar. -->
  <div class="vp-raw api-explorer">
    <StatusBanner />
    <ApiReference :configuration="configuration" />
  </div>
</template>

<style scoped>
  /* The page has no layout of the theme: it shows the status banner itself, and Scalar places its bars below it. */
  .api-explorer {
    --scalar-custom-header-height: var(--vp-layout-top-height);
    padding-top: var(--vp-layout-top-height);
  }
</style>
