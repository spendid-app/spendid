import ui from "@nuxt/ui/vue-plugin";
import { createApp } from "vue";
import App from "./App.vue";
import "./assets/css/main.css";
import { createAppI18n } from "./i18n";
import { iconsWithoutApi } from "./plugins/icons";
import { createAppRouter } from "./router";

createApp(App)
  .use(createAppRouter())
  .use(createAppI18n())
  .use(ui)
  .use(iconsWithoutApi)
  .mount("#app");
