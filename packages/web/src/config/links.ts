import type { AppLocale } from "./i18n";

/** Public repository of the project, linked from the screens without navigation. */
export const REPOSITORY_URL = "https://github.com/spendid-app/spendid";

/** Home page of the documentation site in each language of the application. */
const DOCUMENTATION_URLS: Record<AppLocale, string> = {
  "en-US": "https://docs.spendid.maelchiotti.dev/",
  "fr-FR": "https://docs.spendid.maelchiotti.dev/fr/",
};

/** Documentation of the project in the language of the reader. */
export function documentationUrl(locale: AppLocale): string {
  return DOCUMENTATION_URLS[locale];
}

/** Page of a release of the project on GitHub, from the version of a server (`major.minor.patch`). */
export function releaseUrl(version: string): string {
  return `${REPOSITORY_URL}/releases/tag/v${version}`;
}

/** License of the project, as an SPDX identifier. */
export const LICENSE_ID = "AGPL-3.0-or-later";
