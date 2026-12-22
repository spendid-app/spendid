<script setup lang="ts">
  import UInput from "@nuxt/ui/components/Input.vue";
  import { computed, shallowRef, useId } from "vue";
  import { useI18n } from "vue-i18n";
  import { uiIcons } from "../../config/icons";
  import TooltipButton from "../TooltipButton.vue";

  /**
   * A password input with a button that shows what is typed and hides it again, hidden at first.
   *
   * Its attributes (`autocomplete`, `placeholder`, `autofocus`…) go to the input, which stays the same element whether
   * shown or hidden, so that the browser and password managers fill it.
   */
  defineOptions({ inheritAttrs: false });

  const password = defineModel<string>({ required: true });

  const { t } = useI18n();
  const inputId = useId();
  const visible = shallowRef(false);
  const toggleLabel = computed((): string => (visible.value ? t("auth.hidePassword") : t("auth.showPassword")));

  function toggleVisibility(): void {
    visible.value = !visible.value;
  }
</script>

<template>
  <UInput
    :id="inputId"
    v-model="password"
    :type="visible ? 'text' : 'password'"
    :ui="{ trailing: 'pe-1' }"
    v-bind="$attrs"
  >
    <template #trailing>
      <TooltipButton
        type="button"
        color="neutral"
        variant="link"
        size="sm"
        :icon="visible ? uiIcons.eyeOff : uiIcons.eye"
        :tooltip="toggleLabel"
        :aria-controls="inputId"
        data-test="password-visibility"
        @click="toggleVisibility"
      />
    </template>
  </UInput>
</template>
