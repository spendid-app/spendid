<script setup lang="ts">
  import UAvatar from "@nuxt/ui/components/Avatar.vue";
  import UButton from "@nuxt/ui/components/Button.vue";
  import type { Group } from "@spendid/client";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import type { Layout } from "../../composables/layout";
  import { appIcons } from "../../config/icons";
  import { ROUTE_NAMES, type GroupSection } from "../../router/names";

  interface GroupHeaderProps {
    group: Group;
    /** Active participants of the group, unknown until the list of groups is read. */
    participantCount: number | undefined;
    section: GroupSection;
    layout: Layout;
    /** The group panel of a large window, which its button here collapses and expands. */
    panelId: string;
    panelCollapsed: boolean;
  }

  const { group, participantCount, section, layout, panelId, panelCollapsed } = defineProps<GroupHeaderProps>();
  const emit = defineEmits<{ openParticipants: []; togglePanel: [] }>();

  const { t } = useI18n();

  const phone = computed(() => layout === "phone");
  /** On a phone, the title names the section, except on the expenses, the home of the group. */
  const title = computed(() =>
    phone.value && section !== "expenses" ? t(`group.sectionNames.${section}`) : group.title,
  );
  /** The participants open in a dialog, except on a large window, whose panel shows them. */
  const popup = computed(() => (layout === "large" ? undefined : "dialog"));
  const showsActions = computed(() => !phone.value || section === "expenses");
  const participantsLabel = computed(() =>
    participantCount === undefined ? t("group.participantsTitle") : t("group.participants", participantCount),
  );
</script>

<template>
  <header
    class="gap-2 px-4 sm:gap-3 sm:px-6"
    :class="
      phone
        ? 'flex items-center border-b border-default pt-[calc(0.75rem+env(safe-area-inset-top))] pb-3'
        : 'pane-header'
    "
  >
    <UButton
      v-if="phone"
      :to="{ name: ROUTE_NAMES.home }"
      :icon="appIcons.back"
      :aria-label="t('group.back')"
      color="neutral"
      variant="ghost"
    />
    <UAvatar :text="group.icon ?? undefined" :alt="group.title" class="rounded-md" aria-hidden="true" />
    <h1 class="min-w-0 truncate text-xl font-bold sm:text-2xl">{{ title }}</h1>
    <span class="flex-1" />
    <template v-if="showsActions">
      <UButton
        :icon="appIcons.participants"
        :label="phone ? participantCount?.toString() : participantsLabel"
        :aria-label="participantsLabel"
        :aria-haspopup="popup"
        color="neutral"
        variant="outline"
        @click="emit('openParticipants')"
      />
      <UButton
        :icon="appIcons.invite"
        :label="phone ? undefined : t('group.invite')"
        :aria-label="t('group.invite')"
        :aria-haspopup="popup"
        color="neutral"
        variant="outline"
        @click="emit('openParticipants')"
      />
    </template>
    <UButton
      v-if="layout === 'large'"
      :icon="panelCollapsed ? appIcons.expandPanel : appIcons.collapsePanel"
      :aria-label="panelCollapsed ? t('panel.expand') : t('panel.collapse')"
      :aria-expanded="!panelCollapsed"
      :aria-controls="panelId"
      color="neutral"
      variant="ghost"
      :ui="{ base: 'size-10 justify-center p-0', leadingIcon: 'size-6' }"
      @click="emit('togglePanel')"
    />
  </header>
</template>
