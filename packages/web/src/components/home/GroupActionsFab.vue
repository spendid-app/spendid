<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import { onClickOutside, onKeyStroke } from "@vueuse/core";
  import { shallowRef, useId, useTemplateRef, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import { useRoute } from "vue-router";
  import { appIcons } from "../../config/icons";
  import { ROUTE_NAMES } from "../../router/names";

  const { t } = useI18n();
  const route = useRoute();
  const root = useTemplateRef("root");
  const menuId = useId();
  const open = shallowRef(false);

  const location = { name: ROUTE_NAMES.createOrJoin } as const;

  onClickOutside(root, () => {
    open.value = false;
  });
  onKeyStroke("Escape", () => {
    open.value = false;
  });
  watch(
    () => route.fullPath,
    () => {
      open.value = false;
    },
  );
</script>

<template>
  <!-- A floating button that opens its two choices above it, on a phone, where buttons in the page would take a row. -->
  <div
    ref="root"
    class="fixed end-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-20 flex flex-col items-end gap-3"
    data-test="group-actions-fab"
  >
    <Transition
      enter-active-class="transition duration-200 ease-out motion-reduce:transition-none"
      enter-from-class="translate-y-4 scale-90 opacity-0"
      leave-active-class="transition duration-150 ease-in motion-reduce:transition-none"
      leave-to-class="translate-y-4 scale-90 opacity-0"
    >
      <div v-if="open" :id="menuId" class="flex origin-bottom-right flex-col items-end gap-2">
        <UButton
          :to="location"
          :icon="appIcons.join"
          :label="t('home.join')"
          color="neutral"
          variant="outline"
          size="lg"
          class="rounded-full bg-default shadow-md"
        />
        <UButton
          :to="location"
          :icon="appIcons.createOrJoin"
          :label="t('home.create')"
          size="lg"
          class="rounded-full shadow-md"
        />
      </div>
    </Transition>
    <UButton
      :icon="appIcons.createOrJoin"
      :aria-label="t('nav.createOrJoinGroup')"
      :aria-expanded="open"
      :aria-controls="menuId"
      size="xl"
      class="size-14 justify-center rounded-full shadow-lg"
      :ui="{
        leadingIcon: ['size-7 transition-transform duration-200 motion-reduce:transition-none', open && 'rotate-45'],
      }"
      @click="open = !open"
    />
  </div>
</template>
