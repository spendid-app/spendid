<script setup lang="ts">
  import type { FormSubmitEvent } from "@nuxt/ui";
  import UAvatar from "@nuxt/ui/components/Avatar.vue";
  import UButton from "@nuxt/ui/components/Button.vue";
  import UFileUpload from "@nuxt/ui/components/FileUpload.vue";
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import type { User } from "@spendid/client";
  import { AVATAR_MAX_BYTES, BYTES_PER_MIB, DISPLAY_NAME_LENGTH } from "@spendid/shared";
  import { computed, reactive, shallowRef, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import { useProfileWrites, type PhotoRefusal } from "../../composables/account/profileWrites";
  import { PROFILE_PHOTO_TYPES } from "../../config/account";
  import { appIcons } from "../../config/icons";
  import { displayNameSchema, type DisplayNameForm, type DisplayNameValues } from "../auth/schemas";
  import TooltipButton from "../TooltipButton.vue";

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
  const changed = computed(() => state.name !== profile.displayName);
  const refusal = shallowRef<PhotoRefusal | undefined>(undefined);

  const photoError = computed(() => {
    switch (refusal.value) {
      case "type":
        return t("account.errors.photoType");
      case "image":
        return t("account.errors.photoRefused");
      case "size":
        return t("account.errors.photoSize", { max: AVATAR_MAX_BYTES / BYTES_PER_MIB });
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

  async function save(event: FormSubmitEvent<DisplayNameValues>): Promise<void> {
    const { name } = event.data;

    if (name !== profile.displayName && !(await saveName(name))) {
      return;
    }

    /* The field takes the name as it was saved, without the spaces around it. */
    state.name = name;
  }

  /** What the server would refuse in a file, told before sending it. */
  function refusalOf({ type, size }: File): PhotoRefusal | undefined {
    if (!PROFILE_PHOTO_TYPES.some((accepted) => accepted === type)) {
      return "type";
    }

    return size > AVATAR_MAX_BYTES ? "size" : undefined;
  }

  async function choosePhoto(file: unknown): Promise<void> {
    if (!(file instanceof File)) {
      return;
    }

    refusal.value = refusalOf(file);

    if (refusal.value === undefined) {
      refusal.value = await replacePhoto(file);
    }
  }

  async function dropPhoto(): Promise<void> {
    refusal.value = undefined;
    await removePhoto();
  }
</script>

<template>
  <section class="flex flex-col gap-4" aria-labelledby="account-profile">
    <h2 id="account-profile" class="font-semibold">{{ t("account.profile") }}</h2>
    <UFormField :label="t('account.photo')" :error="photoError" data-test="photo">
      <div class="flex items-center gap-4">
        <UAvatar :src="photoUrl" :alt="profile.displayName" size="3xl" />
        <!-- The same file can be chosen again after a failure. -->
        <UFileUpload
          v-slot="{ open }"
          :model-value="null"
          :accept="PROFILE_PHOTO_TYPES.join(',')"
          :dropzone="false"
          reset
          data-test="photo-file"
          @update:model-value="choosePhoto"
        >
          <div class="flex flex-wrap gap-2">
            <UButton
              :icon="appIcons.choosePhoto"
              :label="t(photoUrl === undefined ? 'account.addPhoto' : 'account.changePhoto')"
              :loading="savingPhoto"
              color="neutral"
              variant="outline"
              @click="open()"
            />
            <UButton
              v-if="photoUrl !== undefined"
              :icon="appIcons.removePhoto"
              :label="t('account.removePhoto')"
              :disabled="savingPhoto"
              color="neutral"
              variant="outline"
              data-test="remove-photo"
              @click="dropPhoto"
            />
          </div>
        </UFileUpload>
      </div>
    </UFormField>
    <UForm :schema="schema" :state="state" class="flex flex-col gap-4" data-test="profile" @submit="save">
      <UFormField name="name" :label="t('auth.fields.name')">
        <UInput
          v-model="state.name"
          :maxlength="DISPLAY_NAME_LENGTH.max"
          :placeholder="t('auth.placeholders.name')"
          autocomplete="nickname"
          class="w-full"
        />
      </UFormField>
      <TooltipButton
        type="submit"
        :icon="appIcons.save"
        :label="t('settings.save')"
        :tooltip="changed ? t('settings.save') : t('settings.nothingToSave')"
        :tooltip-disabled="changed"
        :aria-disabled="!changed"
        :loading="savingName"
        class="self-end"
        data-test="save-profile"
      />
    </UForm>
  </section>
</template>
