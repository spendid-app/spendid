import { useLocalStorage } from "@vueuse/core";
import { defineStore } from "pinia";
import { computed, shallowRef, type ComputedRef } from "vue";
import { KNOWN_ACCOUNT_STORAGE_KEY } from "../config/account";

/** State and actions of {@link useKnownAccountStore}. */
interface KnownAccountStore {
  /** Whether this page or an earlier one of the browser had an account, which did not sign out since. */
  known: ComputedRef<boolean>;
  /** Records that the server told the account of the session. */
  remember: () => void;
  /** Records that the account signed out, or that its session was ended on purpose. */
  forget: () => void;
}

/**
 * Tells a session that ended from a browser that never had one, which the server both answers with 401.
 *
 * It keeps whether there was an account, never which one. The page keeps it too: it knew its account even when another
 * tab signed out since.
 */
export const useKnownAccountStore = defineStore("knownAccount", function knownAccountStore(): KnownAccountStore {
  const stored = useLocalStorage(KNOWN_ACCOUNT_STORAGE_KEY, false);
  const shown = shallowRef(false);
  const known = computed(() => shown.value || stored.value);

  function remember(): void {
    shown.value = true;
    stored.value = true;
  }

  function forget(): void {
    shown.value = false;
    stored.value = false;
  }

  return { known, remember, forget };
});
