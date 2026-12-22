import { defineStore } from "pinia";
import { shallowRef } from "vue";

/** State and actions of {@link useProfilePhotoStore}. */
interface ProfilePhotoStore {
  /** Tells that the photo changed. */
  renew: () => void;
  /** The address of a profile photo with the count, so that the page loads it again once the user changed theirs. */
  addressOf: (url: string) => string;
}

/**
 * Counts the changes of the profile photo since the page was loaded.
 *
 * The address of a photo stays the same when the photo changes, and a page does not load again an image it already
 * shows: the count, added to the address, makes it do so.
 */
export const useProfilePhotoStore = defineStore("profilePhoto", function profilePhotoStore(): ProfilePhotoStore {
  const revision = shallowRef(0);

  function renew(): void {
    revision.value += 1;
  }

  function addressOf(url: string): string {
    return revision.value === 0 ? url : `${url}?revision=${revision.value}`;
  }

  return { renew, addressOf };
});
