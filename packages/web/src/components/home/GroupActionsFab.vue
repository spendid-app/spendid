<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import { onClickOutside, onKeyStroke } from "@vueuse/core";
  import { shallowRef, useId, useTemplateRef, watch } from "vue";
  import { useI18n } from "vue-i18n";
  import { useRoute } from "vue-router";
  import { appIcons } from "../../config/icons";
  import { ROUTE_NAMES } from "../../router/names";
  import FloatingActionButton from "../FloatingActionButton.vue";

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
  <!-- Opens its two choices above it; a click outside of both closes them. -->
  <div ref="root" class="contents">
    <FloatingActionButton
      :icon="appIcons.createOrJoin"
      :label="t('nav.createOrJoinGroup')"
      :expanded="open"
      :controls="menuId"
      data-test="group-actions-fab"
      @click="open = !open"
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
    </FloatingActionButton>
  </div>
</template>
