<script setup lang="ts">
  import type { FormSubmitEvent } from "@nuxt/ui";
  import UAvatar from "@nuxt/ui/components/Avatar.vue";
  import UButton from "@nuxt/ui/components/Button.vue";
  import UFileUpload from "@nuxt/ui/components/FileUpload.vue";
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UIcon from "@nuxt/ui/components/Icon.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import type { User } from "@spendid/client";
  import { AVATAR_MAX_BYTES, BYTES_PER_MIB, DISPLAY_NAME_LENGTH } from "@spendid/shared";
  import { computed, reactive, shallowRef, useTemplateRef, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import { useProfileWrites, type PhotoRefusal } from "../../composables/account/profileWrites";
  import { PROFILE_PHOTO_TYPES } from "../../config/account";
  import { appIcons } from "../../config/icons";
  import { displayNameSchema, type DisplayNameForm, type DisplayNameValues } from "../auth/schemas";
  import ModalActions from "../ModalActions.vue";
  import TooltipButton from "../TooltipButton.vue";
  import PhotoEditorModal from "./PhotoEditorModal.vue";
  import PhotoPreview from "./PhotoPreview.vue";

  interface ProfileSectionProps {
    profile: User;
    /** Address of the photo, `undefined` without one. */
    photoUrl: string | undefined;
  }

  const { profile, photoUrl } = defineProps<ProfileSectionProps>();

  const { t } = useI18n();
  const { saveName, savingName, replacePhoto, removePhoto, savingPhoto } = useProfileWrites();

  const state = reactive<DisplayNameForm>({ name: profile.displayName });
  const schema = displayNameSchema(t);
  const form = useTemplateRef("form");
  /** The photo chosen and not saved yet: a file to send, `null` to remove the current one, `undefined` without one. */
  const photo = shallowRef<File | null | undefined>(undefined);
  const hasPhoto = computed(() => (photo.value === undefined ? photoUrl !== undefined : photo.value !== null));
  /** The photo being framed. */
  const editing = shallowRef<File | undefined>(undefined);
  const changed = computed(() => state.name !== profile.displayName || photo.value !== undefined);
  const saving = computed(() => savingName.value || savingPhoto.value);
  /** Why a photo is refused: by the server, or here when it cannot be opened. */
  const refusal = shallowRef<PhotoRefusal | "unreadable" | undefined>(undefined);

  const photoError = computed(() => {
    switch (refusal.value) {
      case "type":
        return t("account.errors.photoType");
      case "image":
        return t("account.errors.photoRefused");
      case "size":
        return t("account.errors.photoSize", { max: AVATAR_MAX_BYTES / BYTES_PER_MIB });
      case "unreadable":
        return t("account.errors.photoUnreadable");
      case undefined:
        return undefined;
    }
  });

  /* A name changed on another device shows, unless the user is typing one. */
  watch(
    () => profile.displayName,
    (next, previous) => {
      if (state.name === previous) {
        state.name = next;
      }
    },
  );

  async function savePhoto(chosen: File | null): Promise<void> {
    const outcome = chosen === null ? await removePhoto() : await replacePhoto(chosen);

    /* After any other failure, the choice stays, to be saved again. */
    if (outcome === "failed") {
      return;
    }

    refusal.value = outcome === "saved" ? undefined : outcome;
    photo.value = undefined;
  }

  async function save(event: FormSubmitEvent<DisplayNameValues>): Promise<void> {
    const { name } = event.data;

    if (name !== profile.displayName && !(await saveName(name))) {
      return;
    }

    /* The field takes the name as it was saved, without the spaces around it. */
    state.name = name;

    if (photo.value !== undefined) {
      await savePhoto(photo.value);
    }
  }

  /** What the server would refuse in a file, told before framing it. What is sent is always small enough. */
  function refusalOf({ type }: File): PhotoRefusal | undefined {
    return PROFILE_PHOTO_TYPES.some((accepted) => accepted === type) ? undefined : "type";
  }

  function choosePhoto(file: unknown): void {
    if (!(file instanceof File)) {
      return;
    }

    refusal.value = refusalOf(file);

    if (refusal.value === undefined) {
      editing.value = file;
    }
  }

  function applyPhoto(framed: File): void {
    photo.value = framed;
    editing.value = undefined;
  }

  function dropPhoto(): void {
    refusal.value = undefined;
    /* Without a saved photo, dropping the chosen one leaves nothing to change. */
    photo.value = photoUrl === undefined ? undefined : null;
  }

  function refuseUnreadablePhoto(): void {
    refusal.value = "unreadable";
    editing.value = undefined;
  }

  function cancel(): void {
    state.name = profile.displayName;
    photo.value = undefined;
    refusal.value = undefined;
    form.value?.clear();
  }
</script>

<template>
  <div class="flex flex-col">
    <UForm
      ref="form"
      :schema="schema"
      :state="state"
      class="flex flex-1 flex-col gap-4"
      data-test="profile"
      @submit="save"
    >
      <UFormField :error="photoError" :ui="{ error: 'text-center' }" data-test="photo">
        <!-- The same file can be chosen again after a failure. -->
        <UFileUpload
          v-slot="{ open }"
          :model-value="null"
          :accept="PROFILE_PHOTO_TYPES.join(',')"
          :dropzone="false"
          reset
          class="items-center"
          data-test="photo-file"
          @update:model-value="choosePhoto"
        >
          <!-- The photo takes the height the window can spare, within a share of its width; the buttons sit on its edge, at 45 degrees. -->
          <div class="relative size-[clamp(5.25rem,min(calc(45dvh-6.75rem),30vw),9rem)]">
            <!-- Without a photo, the whole round is the button that adds one. -->
            <TooltipButton
              v-if="!hasPhoto"
              :tooltip="t('account.addPhoto')"
              :disabled="saving"
              color="neutral"
              variant="link"
              class="size-full rounded-full p-0"
              data-test="add-photo"
              @click="open()"
            >
              <UAvatar
                :alt="profile.displayName"
                class="size-full text-[clamp(1.6875rem,min(calc(15dvh-2.25rem),9.75vw),3rem)]"
                aria-hidden="true"
              />
              <span
                class="absolute end-[14.6%] bottom-[14.6%] flex translate-x-1/2 translate-y-1/2 rounded-full border border-default bg-default p-2.5"
                aria-hidden="true"
              >
                <UIcon :name="appIcons.addPhoto" class="size-5" />
              </span>
            </TooltipButton>
            <template v-else>
              <PhotoPreview v-if="photo" :file="photo" :alt="profile.displayName" />
              <UAvatar
                v-else
                :src="photoUrl"
                :alt="profile.displayName"
                class="size-full text-[clamp(1.6875rem,min(calc(15dvh-2.25rem),9.75vw),3rem)]"
              />
              <TooltipButton
                :tooltip="t('account.removePhoto')"
                :icon="appIcons.removePhoto"
                :disabled="saving"
                color="error"
                variant="solid"
                size="lg"
                class="absolute start-[14.6%] bottom-[14.6%] -translate-x-1/2 translate-y-1/2 rounded-full hover:bg-[color:color-mix(in_oklab,var(--ui-error),black_15%)] active:bg-[color:color-mix(in_oklab,var(--ui-error),black_15%)]"
                data-test="remove-photo"
                @click="dropPhoto"
              />
              <TooltipButton
                :tooltip="t('account.changePhoto')"
                :icon="appIcons.changePhoto"
                :disabled="saving"
                color="neutral"
                variant="outline"
                size="lg"
                class="absolute end-[14.6%] bottom-[14.6%] translate-x-1/2 translate-y-1/2 rounded-full"
                data-test="change-photo"
                @click="open()"
              />
            </template>
          </div>
        </UFileUpload>
      </UFormField>
      <UFormField name="name" :label="t('auth.fields.name')">
        <UInput
          v-model="state.name"
          :maxlength="DISPLAY_NAME_LENGTH.max"
          :placeholder="t('auth.placeholders.name')"
          autocomplete="nickname"
          class="w-full"
        />
      </UFormField>
      <ModalActions>
        <UButton
          :icon="appIcons.cancel"
          :label="t('settings.cancel')"
          :disabled="!changed || saving"
          color="neutral"
          variant="outline"
          data-test="cancel-profile"
          @click="cancel"
        />
        <TooltipButton
          type="submit"
          :icon="appIcons.save"
          :label="t('settings.save')"
          :tooltip="changed ? t('settings.save') : t('settings.nothingToSave')"
          :tooltip-disabled="changed"
          :aria-disabled="!changed"
          :loading="saving"
          class="max-md:flex-1 max-md:justify-center"
          data-test="save-profile"
        />
      </ModalActions>
    </UForm>
    <!-- Outside the form, which its fields would otherwise belong to. -->
    <PhotoEditorModal
      :file="editing"
      @apply="applyPhoto"
      @close="editing = undefined"
      @unreadable="refuseUnreadablePhoto"
    />
  </div>
</template>
