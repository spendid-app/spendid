import ui from "@nuxt/ui/vue-plugin";
import { client } from "@spendid/client";
import { createApp } from "vue";
import App from "./App.vue";
import { configureApiClient } from "./api/client";
import "./assets/css/main.css";
import "virtual:ui-colors.css";
import { createAppI18n } from "./i18n";
import { dataLayer } from "./plugins/data";
import { iconsWithoutApi } from "./plugins/icons";
import { localDatabase } from "./plugins/localDatabase";
import { createAppRouter } from "./router";
import { preloadPages } from "./router/pages";
import { LocalDatabase } from "./sync/database";

configureApiClient(client, window.location.origin);

/* Safari on iOS shows the pressed state of an element only in a page that listens to touches. */
document.addEventListener("touchstart", () => undefined, { passive: true });

const router = createAppRouter();

createApp(App)
  .use(router)
  .use(dataLayer(router))
  .use(localDatabase(new LocalDatabase()))
  .use(createAppI18n())
  .use(ui)
  .use(iconsWithoutApi)
  .mount("#app");

void preloadPages(router);
