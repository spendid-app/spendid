import type { Mailer } from "../mail/mailer";
import type { RegistrationPolicy } from "../services/registration";
import type { Vars } from "../utils/vars";
import type { AuthSettings } from "./auth";

function registrationPolicy(vars: Vars): RegistrationPolicy {
  if (vars.REGISTRATION !== "invite") {
    return { mode: vars.REGISTRATION };
  }

  if (vars.INVITE_CODE === undefined) {
    throw new Error("INVITE_CODE is required when REGISTRATION is invite.");
  }

  return {
    mode: "invite",
    inviteCode: vars.INVITE_CODE,
  };
}

function allowedOrigins(vars: Vars): string[] {
  return [...new Set([vars.BASE_URL, ...vars.WEB_URLS].map((url) => new URL(url).origin))];
}

/**
 * Builds the settings of authentication from the environment variables.
 *
 * @param vars - Validated environment variables.
 * @param mailer - Sends the e-mails when `SMTP_URL` is set; `undefined` otherwise.
 * @returns The settings.
 * @throws {Error} `REGISTRATION` is `invite` without `INVITE_CODE`, which `readVars` already refuses.
 */
export function authSettings(vars: Vars, mailer: Mailer | undefined): AuthSettings {
  return {
    baseUrl: vars.BASE_URL,
    secret: vars.SECRET_KEY,
    allowedOrigins: allowedOrigins(vars),
    registration: registrationPolicy(vars),
    trustProxy: vars.TRUST_PROXY,
    mailer,
  };
}
