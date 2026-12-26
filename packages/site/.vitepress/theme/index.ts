import type { EnhanceAppContext, Theme } from "vitepress";
import DefaultTheme from "vitepress/theme";
import { defineAsyncComponent, h, type VNode } from "vue";
import StatusBanner from "./StatusBanner.vue";
import "./style.css";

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

/** Default VitePress theme, with the status banner and the API explorer. */
const theme: Theme = { extends: DefaultTheme, Layout: layout, enhanceApp };

export default theme;
