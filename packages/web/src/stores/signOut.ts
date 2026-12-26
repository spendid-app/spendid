import { defineStore } from "pinia";
import { shallowRef, type ShallowRef } from "vue";

/** State of {@link useSignOutStore}. */
interface SignOutStore {
  /** Whether the account is signing out. */
  pending: ShallowRef<boolean>;
}

/**
 * Holds whether the account is signing out, for the shell to cover the page meanwhile.
 *
 * The menu that asks for it cannot: it leaves the page of a phone when the user goes back to a group.
 */
export const useSignOutStore = defineStore("signOut", function signOutStore(): SignOutStore {
  return { pending: shallowRef(false) };
});
