import type { LaunchOptions, ViewportSize } from "playwright/test";

/** Window of the large layout, which shows the expenses beside the rest of the group. */
export const DESKTOP_WINDOW: ViewportSize = { width: 1600, height: 900 };

/** Window of the phone layout. */
export const PHONE_WINDOW: ViewportSize = { width: 390, height: 844 };

/** Window of the layout between the two, where each section of a group is a page. */
export const LAPTOP_WINDOW: ViewportSize = { width: 1024, height: 768 };

/** Address of a private network, that of the servers a browser reaches over plain HTTP without `localhost`. */
export const PRIVATE_HOST = "192.168.77.10";

/** Options of a browser that finds the servers of {@link PRIVATE_HOST} on this machine; the API helper does not. */
export const PRIVATE_NETWORK: LaunchOptions = { args: [`--host-resolver-rules=MAP ${PRIVATE_HOST} 127.0.0.1`] };

/** Language of the browsers, in which the journeys read the texts, the amounts and the dates. */
export const LOCALE = "en-US";

/** Time zone of the browsers, the same on every machine. */
export const TIME_ZONE = "Europe/Paris";

/** Longest waits, generous enough for a loaded machine. */
export const TIMEOUTS_MS = {
  test: 120_000,
  expect: 20_000,
  action: 20_000,
  navigation: 45_000,
  /** From the launch of a server to its first ready answer, migrations included. */
  serverStart: 90_000,
  /** From the request that sends an e-mail to its arrival. */
  mail: 20_000,
} as const;

/** Code that registers an account on the server by invitation. */
export const REGISTRATION_CODE = "e2e-registration-code";

/** Limits of the server that a test can fill quickly. */
export const LOW_LIMITS = { participants: 4, expenses: 3 } as const;

/** Password of every account a journey creates. */
export const PASSWORD = "correct horse battery";

/** Password of an account once a journey changed it. */
export const NEW_PASSWORD = "another long password";

/** Identifier that no group and no expense has. */
export const UNKNOWN_ID = "01a2a4df-0000-7000-8000-000000000000";

/** Requests that read or change one group. */
export const GROUP_REQUESTS = "**/v1/groups/*/**";

/** Requests that read what changed in a group since its last synchronization. */
export const CHANGES_REQUESTS = "**/v1/groups/*/changes?*";

/** Requests that send the changes of a group. */
export const MUTATION_REQUESTS = "**/v1/groups/*/mutations";

/** Request that ends the session. */
export const SIGN_OUT_REQUEST = "**/auth/sign-out";

/** Request that reads the description of the server, its version included. */
export const SERVER_INFO_REQUEST = "**/v1/server";

/** Requests that read an invitation or accept it. */
export const INVITATION_REQUESTS = "**/v1/invitations/**";

/** How long a person holds the button of a mouse, during which the page may move what is under it. */
export const PRESS_MS = 90;
