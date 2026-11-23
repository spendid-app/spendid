import { _api, type IconifyAPIModule } from "@iconify/vue";
import type { Plugin } from "vue";

/**
 * Iconify API module that sends nothing: every query is aborted at once.
 *
 * An icon that is not bundled is therefore marked as missing instead of being fetched from `api.iconify.design`.
 */
const noNetworkModule: IconifyAPIModule = {
  prepare(provider, prefix, icons) {
    return [
      {
        type: "icons",
        provider,
        prefix,
        icons,
      },
    ];
  },
  send(_host, _params, callback) {
    callback("abort", undefined);
  },
};

/**
 * Vue plugin that cuts the Iconify API off, for every provider.
 *
 * Icons come only from the bundle that Nuxt UI builds from `@iconify-json/tabler` (see `src/config/icons.ts`).
 *
 * `addAPIProvider("", { resources: [] })` is not enough: `@iconify/vue` rejects an empty resource
 * list and keeps its default hosts, so the default API module itself is replaced.
 */
export const iconsWithoutApi: Plugin = {
  install(): void {
    _api.setAPIModule("", noNetworkModule);
  },
};
