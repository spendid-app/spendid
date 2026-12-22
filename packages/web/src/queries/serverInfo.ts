import { useQuery } from "@pinia/colada";
import { getServerInfoQuery, type ServerInfo } from "@spendid/client";
import { computed, type ComputedRef } from "vue";
import { SERVER_INFO_STALE_MS } from "../config/api";

/** How an account can be created on the instance. */
export type SignUpMode = "open" | "invite" | "closed";

type ServerLimits = ServerInfo["limits"];

/** What the application reads from the description of the instance, once it is loaded. */
interface ServerInfoState {
  limits: ComputedRef<ServerLimits | undefined>;
  signUpMode: ComputedRef<SignUpMode | undefined>;
  /** Whether the instance sends e-mails: then it resets forgotten passwords and confirms new addresses. */
  sendsEmails: ComputedRef<boolean | undefined>;
  /** Push services the instance delivers notifications through. */
  pushProviders: ComputedRef<ServerInfo["pushProviders"] | undefined>;
  /** Version of the server, as `major.minor.patch`. */
  version: ComputedRef<string | undefined>;
  /** True when the server runs another version than the one this application was built with. */
  outdated: ComputedRef<boolean>;
}

/** The sign-up mode of a registration value; a value that a later server added closes sign-up. */
function signUpModeOf(registration: ServerInfo["registration"]): SignUpMode {
  switch (registration) {
    case "open":
      return "open";
    case "invite":
      return "invite";
    case "closed":
      return "closed";
    default:
      return "closed";
  }
}

/**
 * Reads `GET /v1/server`: the limits, the registration mode, the e-mails and the version of the instance.
 *
 * The server serves this application itself, so any other version means the page was loaded before an update.
 */
export function useServerInfo(): ServerInfoState {
  const { data } = useQuery(() => ({ ...getServerInfoQuery(), staleTime: SERVER_INFO_STALE_MS }));

  return {
    limits: computed(() => data.value?.limits),
    signUpMode: computed(() => (data.value === undefined ? undefined : signUpModeOf(data.value.registration))),
    sendsEmails: computed(() => data.value?.sendsEmails),
    pushProviders: computed(() => data.value?.pushProviders),
    version: computed(() => data.value?.version),
    outdated: computed(() => data.value !== undefined && data.value.version !== import.meta.env.APP_VERSION),
  };
}
