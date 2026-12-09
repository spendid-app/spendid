import { defineQueryOptions, useQuery } from "@pinia/colada";
import { getServerInfo, type ServerInfo } from "@spendid/client";
import { computed, type ComputedRef } from "vue";
import { SERVER_INFO_STALE_MS } from "../config/api";

/** How an account can be created on the instance. */
type SignUpMode = "open" | "invite" | "closed";

type ServerLimits = ServerInfo["limits"];

/** What the application reads from the description of the instance, once it is loaded. */
interface ServerInfoState {
  limits: ComputedRef<ServerLimits | undefined>;
  signUpMode: ComputedRef<SignUpMode | undefined>;
  /** True when the server runs another version than the one this application was built with. */
  outdated: ComputedRef<boolean>;
}

const serverInfoQuery = defineQueryOptions({
  key: ["server"],
  async query({ signal }): Promise<ServerInfo> {
    const { data } = await getServerInfo({ throwOnError: true, signal });

    return data;
  },
  staleTime: SERVER_INFO_STALE_MS,
});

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
 * Reads `GET /v1/server`: the limits, the registration mode and the version of the instance.
 *
 * The server serves this application itself, so any other version means the page was loaded before an update.
 */
export function useServerInfo(): ServerInfoState {
  const { data } = useQuery(serverInfoQuery);

  return {
    limits: computed(() => data.value?.limits),
    signUpMode: computed(() => (data.value === undefined ? undefined : signUpModeOf(data.value.registration))),
    outdated: computed(() => data.value !== undefined && data.value.version !== import.meta.env.APP_VERSION),
  };
}
