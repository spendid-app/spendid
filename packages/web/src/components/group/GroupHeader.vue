<script setup lang="ts">
  import UAvatar from "@nuxt/ui/components/Avatar.vue";
  import UButton from "@nuxt/ui/components/Button.vue";
  import type { Group } from "@spendid/client";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import type { Layout } from "../../composables/layout";
  import { appIcons } from "../../config/icons";
  import { ROUTE_NAMES, type GroupSection } from "../../router/names";
  import TooltipButton from "../TooltipButton.vue";

  interface GroupHeaderProps {
    group: Group;
    /** Active participants of the group, unknown until the list of groups is read. */
    participantCount: number | undefined;
    section: GroupSection;
    layout: Layout;
  }

  const { group, participantCount, section, layout } = defineProps<GroupHeaderProps>();
  const emit = defineEmits<{ openParticipants: [] }>();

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
    <TooltipButton
      v-if="phone"
      :to="{ name: ROUTE_NAMES.home }"
      :icon="appIcons.back"
      :tooltip="t('group.back')"
      color="neutral"
      variant="ghost"
    />
    <UAvatar
      :text="group.icon ?? undefined"
      :alt="group.title"
      class="rounded-md"
      :ui="{ root: 'bg-transparent' }"
      aria-hidden="true"
    />
    <!-- Raised so that its letters, which sit low in their line box, look centred on the icon of the group. -->
    <h1 class="min-w-0 -translate-y-px truncate text-xl font-bold sm:-translate-y-0.5 sm:text-2xl">{{ title }}</h1>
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
      <TooltipButton
        :icon="appIcons.invite"
        :label="phone ? undefined : t('group.invite')"
        :tooltip="t('group.invite')"
        :tooltip-disabled="!phone"
        :aria-haspopup="popup"
        color="neutral"
        variant="outline"
        @click="emit('openParticipants')"
      />
    </template>
  </header>
</template>
