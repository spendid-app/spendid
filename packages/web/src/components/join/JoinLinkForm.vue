<script setup lang="ts">
  import type { FormSubmitEvent } from "@nuxt/ui";
  import UButton from "@nuxt/ui/components/Button.vue";
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import { computed, reactive } from "vue";
  import { useI18n } from "vue-i18n";
  import { useRouter } from "vue-router";
  import { useFirstField } from "../../composables/shell/firstField";
  import { appIcons } from "../../config/icons";
  import { invitationPath } from "../../router/names";
  import { pageLoaded } from "../../router/pages";
  import {
    joinLinkSchema,
    readInvitationLink,
    type JoinLinkForm,
    type JoinLinkValues,
  } from "../../domain/join/invitationLink";
  import TooltipButton from "../TooltipButton.vue";

  interface JoinLinkFormProps {
    /** Identifier of the text that describes the form. */
    descriptionId: string;
  }

  const { descriptionId } = defineProps<JoinLinkFormProps>();
  const emit = defineEmits<{ cancel: [] }>();

  const { t } = useI18n();
  const firstField = useFirstField({ onTouch: true });
  const router = useRouter();

  /* The link holds a secret: it lives in this form only, which closing the dialog unmounts. */
  const state = reactive<JoinLinkForm>({ link: "" });
  const schema = computed(() => joinLinkSchema(t, (text) => readInvitationLink(text, router)));
  /** The start of an invitation link of this server, as `InvitationCard` writes it. */
  const placeholder = `${new URL(invitationPath(""), window.location.origin).href}…`;

  /** Opens the invitation in place of the dialog, so that Back returns to the page under it. */
  async function submit(event: FormSubmitEvent<JoinLinkValues>): Promise<void> {
    await pageLoaded(router.replace(invitationPath(event.data.link)));
  }
</script>

<template>
  <!-- Checked on submit only: the field opens empty, and leaving it to copy the link elsewhere is no mistake yet. -->
  <UForm :schema="schema" :state="state" :validate-on="[]" class="flex flex-col gap-4" @submit="submit">
    <p :id="descriptionId" class="text-sm text-muted">{{ t("joinLink.description") }}</p>
    <UFormField name="link" :label="t('joinLink.link')">
      <!-- Not of type url: the browser would refuse a text with its own message, before the form explains why. -->
      <UInput
        v-model="state.link"
        v-bind="firstField"
        inputmode="url"
        autocomplete="off"
        autocapitalize="off"
        :spellcheck="false"
        :placeholder="placeholder"
        class="w-full"
        data-test="invitation-link"
      />
    </UFormField>
    <div class="flex justify-end gap-2">
      <UButton
        color="neutral"
        variant="outline"
        :icon="appIcons.cancel"
        :label="t('app.cancel')"
        @click="emit('cancel')"
      />
      <TooltipButton
        type="submit"
        :icon="appIcons.join"
        :label="t('joinLink.submit')"
        data-test="open-invitation"
        :tooltip="t('joinLink.submit')"
        tooltip-disabled
        shortcut="submitForm"
      />
    </div>
  </UForm>
</template>
