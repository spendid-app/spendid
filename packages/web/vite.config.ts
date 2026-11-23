import ui from "@nuxt/ui/vite";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vitest/config";
import { uiIcons } from "./src/config/icons.ts";

export default defineConfig({
  plugins: [
    vue(),
    ui({
      ui: { icons: uiIcons },
      autoImport: false,
      components: false,
      icon: { clientBundle: { scan: true } },
    }),
  ],
  test: {
    environment: "jsdom",
  },
});
