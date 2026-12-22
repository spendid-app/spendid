/** Public repository of the project, linked from the screens without navigation. */
export const REPOSITORY_URL = "https://github.com/spendid-app/spendid";

/** Documentation of the project, linked from the screens without navigation: its sources until the site is online. */
export const DOCUMENTATION_URL = `${REPOSITORY_URL}/tree/main/packages/site/docs/en`;

/** Page of a release of the project on GitHub, from the version of a server (`major.minor.patch`). */
export function releaseUrl(version: string): string {
  return `${REPOSITORY_URL}/releases/tag/v${version}`;
}

/** License of the project, as an SPDX identifier. */
export const LICENSE_ID = "AGPL-3.0-or-later";
