import { useData, type EnhanceAppContext, type Theme } from "vitepress";
import DefaultTheme from "vitepress/theme";
import type { MermaidToolbarOptions, ToolbarTextOverrides } from "vitepress-mermaid-renderer";
import { defineAsyncComponent, h, watch, type VNode } from "vue";
import StatusBanner from "./StatusBanner.vue";
import "./style.css";

const FRENCH_TOOLBAR_TEXT: ToolbarTextOverrides = {
  zoomIn: "Zoom avant",
  zoomOut: "Zoom arrière",
  resetView: "Réinitialiser la vue",
  copyCode: "Copier le code",
  copyCodeCopied: "Copié",
  download: "Télécharger le diagramme",
  toggleFullscreen: "Plein écran",
  renderErrorText: "Le diagramme n'a pas pu être affiché",
  toggleErrorDetailsText: "Afficher les détails",
  toggleErrorDetailsHideText: "Masquer les détails",
  toggleToolbarExpand: "Déplier la barre d'outils",
  toggleToolbarCollapse: "Replier la barre d'outils",
};

function toolbarIn(localeIndex: string): MermaidToolbarOptions {
  return {
    downloadFormat: "svg",
    desktop: {
      download: "enabled",
    },
    fullscreen: {
      download: "enabled",
    },
    i18n: {
      localeIndex,
      locales: {
        fr: {
          tooltips: FRENCH_TOOLBAR_TEXT,
        },
      },
    },
  };
}

async function showMermaidDiagrams(localeIndex: string, isDark: boolean): Promise<void> {
  const { createMermaidRenderer } = await import("vitepress-mermaid-renderer");
  createMermaidRenderer({
    theme: isDark ? "dark" : "default",
  }).setToolbar(toolbarIn(localeIndex));
}

function setup(): void {
  // Mermaid needs the DOM, so diagrams are rendered in the browser only. Loading it on demand keeps its large bundle
  // off the pages until the app has started; if it fails, the diagrams stay readable as code blocks.
  if (import.meta.env.SSR) {
    return;
  }

  const { localeIndex, isDark } = useData();
  watch(
    [localeIndex, isDark],
    ([index, dark]) => {
      showMermaidDiagrams(index, dark).catch(reportError);
    },
    {
      immediate: true,
    },
  );
}

function enhanceApp({ app }: EnhanceAppContext): void {
  // Scalar is large: only the page that shows it loads it.
  app.component(
    "ApiReference",
    defineAsyncComponent(() => import("./ApiReference.vue")),
  );
}

/** Layout of the default theme, with the status of the project above every page. */
function layout(): VNode {
  return h(DefaultTheme.Layout, null, { "layout-top": () => h(StatusBanner) });
}

/** Default VitePress theme, with a status banner and Mermaid diagrams that follow the language and the color theme. */
const theme: Theme = { extends: DefaultTheme, Layout: layout, setup, enhanceApp };

export default theme;
