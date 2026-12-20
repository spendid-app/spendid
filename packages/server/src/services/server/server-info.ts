import { MAX_CATEGORIES_PER_GROUP } from "@spendid/shared";
import type { ServerLimits } from "@spendid/shared";
import type { PushProvider, RegistrationMode, ServerInfo } from "../../models/server-info";
import { SERVER_VERSION } from "../../utils/server-version";

/** Settings of the server that a client learns before it signs in. */
export type ServerInfoSettings = {
  /** Who may sign up, from `REGISTRATION`. */
  readonly registration: RegistrationMode;
  /** Whether the server sends e-mails, with `SMTP_URL`. */
  readonly sendsEmails: boolean;
  /** Effective limits, from the `LIMIT_*` variables. */
  readonly limits: ServerLimits;
  /** Oldest accepted version of the mobile app, `MIN_CLIENT_VERSION`; undefined when every version is accepted. */
  readonly minClientVersion: string | undefined;
};

/** Push services the server delivers through: none, until it sends notifications. */
const PUSH_PROVIDERS_SERVED: readonly PushProvider[] = [];

/**
 * Describes the server for a client that has not signed in yet.
 *
 * @param settings - Registration mode, e-mails, limits and oldest accepted client version of the instance.
 * @returns The version of the server with these settings and the fixed limits, the oldest client version `null`
 *   without one.
 */
export function describeServer(settings: ServerInfoSettings): ServerInfo {
  return {
    version: SERVER_VERSION,
    registration: settings.registration,
    sendsEmails: settings.sendsEmails,
    pushProviders: [...PUSH_PROVIDERS_SERVED],
    limits: { ...settings.limits, categoriesPerGroup: MAX_CATEGORIES_PER_GROUP },
    minClientVersion: settings.minClientVersion ?? null,
  };
}
