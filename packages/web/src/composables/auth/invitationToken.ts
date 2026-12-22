import { computed, type ComputedRef } from "vue";
import { useRoute, useRouter } from "vue-router";
import { invitationTokenOf } from "../../router/redirect";

/** The token of the invitation that the user returns to once signed in, `undefined` when they came from elsewhere. */
export function useInvitationToken(): ComputedRef<string | undefined> {
  const router = useRouter();
  const route = useRoute();

  return computed(() => invitationTokenOf(router, route));
}
