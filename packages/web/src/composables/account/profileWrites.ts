import { useMutation, useQueryCache } from "@pinia/colada";
import {
  getProfileQueryKey,
  removeAvatarMutation,
  replaceAvatarMutation,
  updateProfileMutation,
  type User,
} from "@spendid/client";
import { computed, type ComputedRef } from "vue";
import { ApiError } from "../../api/errors";
import { succeeded } from "../../lib/requests";
import { invalidateMemberProfiles } from "../../queries/memberProfiles";
import { useProfile } from "../../queries/profile";
import { useApiErrorStore } from "../../stores/apiErrors";
import { usePreferencesStore, type LocalePreference } from "../../stores/preferences";

/**
 * Why a photo is refused, which the screen explains itself.
 *
 * `type`: a type the application does not take. `image`: an image the server cannot use, of another format,
 * unreadable or of too many pixels. `size`: a file too heavy.
 */
export type PhotoRefusal = "type" | "image" | "size";

/** What came of a change of the photo. A failure other than a refusal of the file is reported as any other. */
type PhotoOutcome = "saved" | "failed" | PhotoRefusal;

/**
 * What changes the profile of the account, online.
 *
 * A failure is reported as any other, unless said otherwise, until the next change.
 */
interface ProfileWrites {
  /** Changes the display name, and resolves whether the server took it. */
  saveName: (displayName: string) => Promise<boolean>;
  savingName: ComputedRef<boolean>;
  /**
   * Changes the language of this device and of the account, in which the server writes to the user.
   *
   * The device keeps its language when the server did not take the new one.
   */
  chooseLanguage: (choice: LocalePreference) => Promise<void>;
  savingLanguage: ComputedRef<boolean>;
  replacePhoto: (file: File) => Promise<PhotoOutcome>;
  removePhoto: () => Promise<PhotoOutcome>;
  /** Whether a change of the photo is under way. */
  savingPhoto: ComputedRef<boolean>;
}

/** The refusal of a photo that an error of its request tells, `undefined` for any other failure. */
function photoRefusalOf(error: unknown): PhotoRefusal | undefined {
  if (!(error instanceof ApiError) || error.failure.kind !== "rejected") {
    return undefined;
  }

  const { code } = error.failure;

  if (code === "invalid_request") {
    return "image";
  }

  return code === "payload_too_large" ? "size" : undefined;
}

/** Changes the profile of the signed-in account. */
export function useProfileWrites(): ProfileWrites {
  const cache = useQueryCache();
  const errors = useApiErrorStore();
  const preferences = usePreferencesStore();
  const { profile } = useProfile();

  function show(changed: User): void {
    cache.setQueryData(getProfileQueryKey(), changed);
  }

  /** Shows a change that the members of a group see too, on the participants that may be under the settings. */
  function showToMembers(changed: User): void {
    show(changed);
    void invalidateMemberProfiles(cache);
  }

  const naming = useMutation({ ...updateProfileMutation(), onSuccess: showToMembers });
  const translation = useMutation({ ...updateProfileMutation(), onSuccess: show });
  const replacement = useMutation({
    /* The generated check of the request takes a file for a text, and would refuse every one. */
    ...replaceAvatarMutation({ requestValidator: undefined }),
    meta: { explainedCodes: ["invalid_request", "payload_too_large"] as const },
    onSuccess: showToMembers,
  });
  const removal = useMutation({
    ...removeAvatarMutation(),
    onSuccess: (): void => {
      if (profile.value !== undefined) {
        showToMembers({ ...profile.value, avatarUrl: null });
      }
    },
  });

  return {
    async saveName(displayName: string): Promise<boolean> {
      errors.dismiss();

      return await succeeded(naming.mutateAsync({ body: { displayName } }));
    },
    savingName: naming.isLoading,
    async chooseLanguage(choice: LocalePreference): Promise<void> {
      errors.dismiss();
      const locale = preferences.localeOf(choice);

      if (profile.value?.locale === locale || (await succeeded(translation.mutateAsync({ body: { locale } })))) {
        preferences.localePreference = choice;
      }
    },
    savingLanguage: translation.isLoading,
    async replacePhoto(file: File): Promise<PhotoOutcome> {
      errors.dismiss();

      try {
        await replacement.mutateAsync({ body: { file } });

        return "saved";
      } catch (error) {
        return photoRefusalOf(error) ?? "failed";
      }
    },
    async removePhoto(): Promise<PhotoOutcome> {
      errors.dismiss();

      return (await succeeded(removal.mutateAsync({}))) ? "saved" : "failed";
    },
    savingPhoto: computed(() => replacement.isLoading.value || removal.isLoading.value),
  };
}
