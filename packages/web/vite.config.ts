import ui from "@nuxt/ui/vite";
import vue from "@vitejs/plugin-vue";
import { loadEnv, type ProxyOptions } from "vite";
import { defineConfig } from "vitest/config";
import rootPackage from "../../package.json" with { type: "json" };
import { API_BASE_PATH, AUTH_BASE_PATH, DEFAULT_DEV_API_URL } from "./src/config/api.ts";
import { appIcons, uiIcons } from "./src/config/icons.ts";
import { uiColorsPlugin } from "./src/build/uiColors.ts";
import { uiAlert, uiButton, uiColors, uiMenu, uiToast, uiTones } from "./src/config/theme.ts";

/** How long a test of the web client may last, in milliseconds: several waits in a row, on a loaded machine. */
const TEST_TIMEOUT_MS = 20_000;

/** Forwards the API and the authentication routes to a local server, so the page and the API share one origin. */
function apiProxy(target: string): Record<string, ProxyOptions> {
  return {
    [API_BASE_PATH]: { target, changeOrigin: true },
    [AUTH_BASE_PATH]: { target, changeOrigin: true },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, "SPENDID_");

  return {
    plugins: [
      uiColorsPlugin(uiColors, uiTones),
      vue(),
      ui({
        ui: {
          colors: uiColors,
          icons: uiIcons,
          alert: uiAlert,
          button: uiButton,
          dropdownMenu: uiMenu,
          contextMenu: uiMenu,
          toast: uiToast,
        },
        // The application applies the color mode itself, without the inline style that VueUse adds by default.
        colorMode: false,
        autoImport: false,
        components: false,
        icon: { clientBundle: { scan: true, icons: Object.values(appIcons) } },
      }),
    ],
    define: {
      "import.meta.env.APP_VERSION": JSON.stringify(rootPackage.version),
      // The messages are read by the compiler of the application (`src/lib/icuMessage.ts`): that of vue-i18n stays out.
      __INTLIFY_DROP_MESSAGE_COMPILER__: "true",
    },
    server: {
      proxy: apiProxy(env["SPENDID_API_URL"] ?? DEFAULT_DEV_API_URL),
    },
    test: {
      environment: "jsdom",
      setupFiles: ["src/__tests__/support/setup.ts"],
      testTimeout: TEST_TIMEOUT_MS,
      // Undoes the spies of a test before the next one, even when it failed.
      restoreMocks: true,
      // Vitest empties every stylesheet unless told otherwise: a test reads the colors of this one as text.
      css: { include: /\/assets\/css\/main\.css\?raw$/ },
    },
  };
});
