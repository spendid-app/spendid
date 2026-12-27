<script setup lang="ts">
  import UKbd from "@nuxt/ui/components/Kbd.vue";
  import USwitch from "@nuxt/ui/components/Switch.vue";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { useShortcutKeys } from "../../composables/shell/shortcuts";
  import { SHORTCUT_NAMES, SHORTCUT_PLACES, shortcutOf } from "../../config/shortcuts";
  import { usePreferencesStore } from "../../stores/preferences";

  const { t } = useI18n();
  const preferences = usePreferencesStore();
  const keysOf = useShortcutKeys();

  const places = computed(() =>
    SHORTCUT_PLACES.map((place) => ({
      place,
      shortcuts: SHORTCUT_NAMES.filter((name) => shortcutOf(name).place === place).map((name) => ({
        name,
        label: t(shortcutOf(name).labelKey),
        keys: keysOf(name),
      })),
    })),
  );
</script>

<template>
  <div class="flex flex-col gap-4">
    <USwitch
      v-model="preferences.shortcuts"
      :label="t('shortcuts.enable')"
      :description="t('shortcuts.enableHelp')"
      class="flex-row-reverse justify-between"
      :ui="{ wrapper: 'ms-0' }"
      data-test="shortcuts-switch"
    />
    <table class="w-full text-sm" :aria-label="t('shortcuts.enable')" data-test="shortcuts">
      <thead class="text-muted">
        <tr>
          <th scope="col" class="py-1.5 text-start font-medium">{{ t("shortcuts.columns.action") }}</th>
          <th scope="col" class="py-1.5 text-end font-medium">{{ t("shortcuts.columns.keys") }}</th>
        </tr>
      </thead>
      <tbody v-for="{ place, shortcuts } in places" :key="place">
        <tr>
          <th colspan="2" scope="rowgroup" class="pt-4 pb-1.5 text-start font-semibold">
            {{ t(`shortcuts.places.${place}`) }}
          </th>
        </tr>
        <tr v-for="{ name, label, keys } in shortcuts" :key="name" data-test="shortcut">
          <td class="py-1.5">{{ label }}</td>
          <td class="py-1.5 text-end">
            <span class="inline-flex gap-1"><UKbd v-for="key in keys" :key="key" :value="key" /></span>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
