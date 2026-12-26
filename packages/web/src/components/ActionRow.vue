<script setup lang="ts">
  import { useOnline } from "@vueuse/core";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import TooltipButton from "./TooltipButton.vue";

  /** An action that goes to the server at once, shown as a row: what it does, or why it cannot be done, and its button. */
  interface ActionRowProps {
    title: string;
    description: string;
    /** Text of the button. */
    label: string;
    icon: string;
    /** The color of errors for an action that loses something, that of warnings for one that matters without loss. */
    color?: "neutral" | "warning" | "error";
    loading?: boolean;
    /** Why the action cannot be used, being offline aside. */
    refusal?: string | undefined;
    /** Names the button for the tests. */
    buttonTest: string;
  }

  const {
    title,
    description,
    label,
    icon,
    color = "neutral",
    loading = false,
    refusal = undefined,
    buttonTest,
  } = defineProps<ActionRowProps>();
  const emit = defineEmits<{ run: [] }>();

  const { t } = useI18n();
  /** A browser that says it is online may still not reach the server. */
  const online = useOnline();

  /** Why the button cannot be used right now. */
  const block = computed(() => (online.value ? refusal : t("settings.offline")));

  function runUnlessBlocked(): void {
    if (block.value === undefined) {
      emit("run");
    }
  }
</script>

<template>
  <li class="flex items-center gap-4 py-3">
    <div class="flex min-w-0 flex-1 flex-col">
      <span class="text-sm font-medium">{{ title }}</span>
      <span class="text-sm text-muted">{{ refusal ?? description }}</span>
    </div>
    <TooltipButton
      :icon="icon"
      :label="label"
      :tooltip="block ?? title"
      :tooltip-disabled="block === undefined"
      :color="color"
      :loading="loading"
      :aria-disabled="block !== undefined"
      variant="outline"
      :data-test="buttonTest"
      @click="runUnlessBlocked"
    />
  </li>
</template>
