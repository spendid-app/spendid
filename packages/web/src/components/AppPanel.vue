<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import USlideover from "@nuxt/ui/components/Slideover.vue";
  import { computed, nextTick, useId, useTemplateRef, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import type { Layout } from "../composables/layout";
  import { appIcons } from "../config/icons";

  interface AppPanelProps {
    title: string;
    layout: Layout;
  }

  const { title, layout } = defineProps<AppPanelProps>();
  const open = defineModel<boolean>("open", { required: true });

  const { t } = useI18n();
  const titleId = useId();
  const heading = useTemplateRef<HTMLHeadingElement>("heading");

  /** On a large window the panel sits beside the content, which stays usable; elsewhere it covers it. */
  const inline = computed(() => layout === "large");
  const overlayOpen = computed({
    get: () => open.value && !inline.value,
    set: (value: boolean) => {
      open.value = value;
    },
  });

  /** The dialog of an overlay moves focus by itself; the inline panel does it here. */
  let returnFocusTo: HTMLElement | null = null;

  watch(
    () => open.value && inline.value,
    async (shown, wasShown) => {
      if (shown) {
        returnFocusTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        await nextTick();
        heading.value?.focus();

        return;
      }

      if (wasShown && !open.value) {
        returnFocusTo?.focus();
        returnFocusTo = null;
      }
    },
    { immediate: true },
  );

  function close(): void {
    open.value = false;
  }
</script>

<template>
  <section
    v-if="inline && open"
    :aria-labelledby="titleId"
    class="sticky top-0 flex h-dvh w-lg shrink-0 flex-col border-s border-default bg-default"
    @keydown.esc="close"
  >
    <header class="flex items-center justify-between gap-2 border-b border-default px-4 py-3 sm:px-6">
      <h2 :id="titleId" ref="heading" tabindex="-1" class="text-lg font-semibold outline-none">{{ title }}</h2>
      <UButton :icon="appIcons.close" :aria-label="t('panel.close')" color="neutral" variant="ghost" @click="close" />
    </header>
    <div class="flex min-h-0 flex-1 flex-col overflow-y-auto p-4 sm:p-6">
      <slot />
    </div>
  </section>
  <USlideover
    v-model:open="overlayOpen"
    :title="title"
    side="right"
    :ui="{ content: layout === 'phone' ? 'max-w-none' : 'max-w-md' }"
  >
    <template #body>
      <slot />
    </template>
  </USlideover>
</template>
