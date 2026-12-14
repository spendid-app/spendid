/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Version of the repository the application was built from, from the root `package.json`. */
  readonly APP_VERSION: string;
}

/** Stylesheet of the colors of Nuxt UI, written at build time by `uiColorsPlugin`. */
declare module "virtual:ui-colors.css";
