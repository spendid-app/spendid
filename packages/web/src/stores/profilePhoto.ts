import { defineStore } from "pinia";
import { readonly, shallowRef, type Ref } from "vue";

/** State and actions of {@link useProfilePhotoStore}. */
interface ProfilePhotoStore {
  /** How many times the user changed their photo since the page was loaded. */
  revision: Readonly<Ref<number>>;
  /** Tells that the photo changed. */
  renew: () => void;
}

/**
 * Counts the changes of the profile photo.
 *
 * The address of a photo stays the same when the photo changes, and a page does not load again an image it already
 * shows: the count, added to the address, makes it do so.
 */
export const useProfilePhotoStore = defineStore("profilePhoto", function profilePhotoStore(): ProfilePhotoStore {
  const revision = shallowRef(0);

  function renew(): void {
    revision.value += 1;
  }

  return { revision: readonly(revision), renew };
});
