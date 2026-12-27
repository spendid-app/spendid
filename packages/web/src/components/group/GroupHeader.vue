<script setup lang="ts">
  import UAvatar from "@nuxt/ui/components/Avatar.vue";
  import UAvatarGroup from "@nuxt/ui/components/AvatarGroup.vue";
  import type { DropdownMenuItem } from "@nuxt/ui";
  import UDropdownMenu from "@nuxt/ui/components/DropdownMenu.vue";
  import UFieldGroup from "@nuxt/ui/components/FieldGroup.vue";
  import type { Group, Participant } from "@spendid/client";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import type { RouteLocationRaw } from "vue-router";
  import { useSectionLocation } from "../../composables/groups/sectionLocation";
  import type { Layout } from "../../composables/shell/layout";
  import { useShortcutHints } from "../../composables/shell/shortcuts";
  import { HEADER_INITIALS_MAX } from "../../config/groups";
  import { appIcons } from "../../config/icons";
  import type { ShortcutName } from "../../config/shortcuts";
  import {
    newExpenseLocation,
    PHONE_TAB_SECTIONS,
    ROUTE_NAMES,
    GROUP_SECTIONS,
    type GroupSection,
  } from "../../router/names";
  import TooltipButton from "../TooltipButton.vue";

  interface GroupHeaderProps {
    group: Group;
    /** Active participants of the group. */
    participants: readonly Participant[];
    section: GroupSection;
    layout: Layout;
  }

  /** Where the back button of a phone leads. */
  interface BackLink {
    to: RouteLocationRaw;
    label: string;
    shortcut: ShortcutName;
  }

  const { group, participants, section, layout } = defineProps<GroupHeaderProps>();
  const emit = defineEmits<{ openParticipants: []; openInvite: [] }>();

  const { t } = useI18n();
  const sectionLocation = useSectionLocation(() => group.id);
  const hintOf = useShortcutHints();

  const phone = computed(() => layout === "phone");
  /** On a phone, a section that no tab shows is a page of its own: the title names it, and Back leaves it. */
  const inMenu = computed(() => phone.value && !PHONE_TAB_SECTIONS.includes(section));
  const title = computed(() => (inMenu.value ? t(`group.sectionNames.${section}`) : group.title));
  const back = computed((): BackLink =>
    inMenu.value
      ? { to: sectionLocation("expenses"), label: t("group.backToExpenses"), shortcut: "expenses" }
      : { to: { name: ROUTE_NAMES.home }, label: t("group.back"), shortcut: "overview" },
  );
  const menuSections = computed((): DropdownMenuItem[] =>
    GROUP_SECTIONS.filter((other) => !PHONE_TAB_SECTIONS.includes(other)).map((other) => ({
      label: t(`group.sectionNames.${other}`),
      icon: appIcons[other],
      to: sectionLocation(other),
      kbds: hintOf(other)?.keys ?? [],
    })),
  );
  const participantsLabel = computed(() => t("group.participants", participants.length));
  const otherAdditions = computed((): DropdownMenuItem[] => [
    {
      label: t("group.addReimbursement"),
      icon: appIcons.addReimbursement,
      to: newExpenseLocation(group.id, "reimbursement"),
      kbds: hintOf("addReimbursement")?.keys ?? [],
    },
  ]);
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
      :to="back.to"
      :icon="appIcons.back"
      :tooltip="back.label"
      :shortcut="back.shortcut"
      color="neutral"
      variant="ghost"
    />
    <UAvatar
      v-if="!inMenu"
      :text="group.icon ?? undefined"
      :alt="group.title"
      size="lg"
      class="rounded-md"
      :ui="{ root: 'bg-transparent', fallback: 'text-2xl sm:text-3xl' }"
      aria-hidden="true"
    />
    <!-- Raised so that its letters, which sit low in their line box, look centred on the icon of the group.
         On a phone, its line is as tall as the icon, so that the header keeps its height on a page without it. -->
    <h1 class="min-w-0 -translate-y-px truncate text-xl font-bold max-md:leading-9 sm:-translate-y-0.5 sm:text-2xl">
      {{ title }}
    </h1>
    <span class="flex-1" />
    <!-- Compact on the narrowest phones, roomier from 25rem. -->
    <UDropdownMenu v-if="phone" :items="menuSections" :content="{ align: 'end' }">
      <TooltipButton :icon="appIcons.more" :tooltip="t('group.more')" color="neutral" variant="ghost" />
    </UDropdownMenu>
    <!-- On a phone, the participants section offers to invite, and the add button floats over the expenses. -->
    <template v-if="!phone">
      <TooltipButton
        :label="participantsLabel"
        :tooltip="participantsLabel"
        tooltip-disabled
        shortcut="participants"
        color="neutral"
        variant="outline"
        @click="emit('openParticipants')"
      >
        <template #leading>
          <UAvatarGroup :max="HEADER_INITIALS_MAX" size="2xs" aria-hidden="true" data-test="initials">
            <UAvatar v-for="{ id, name } in participants" :key="id" :alt="name" />
          </UAvatarGroup>
        </template>
      </TooltipButton>
      <TooltipButton
        :icon="appIcons.invite"
        :label="t('group.invite')"
        :tooltip="t('group.invite')"
        tooltip-disabled
        shortcut="invite"
        aria-haspopup="dialog"
        color="neutral"
        variant="outline"
        data-test="invite"
        @click="emit('openInvite')"
      />
      <UFieldGroup>
        <TooltipButton
          :to="newExpenseLocation(group.id)"
          :icon="appIcons.addExpense"
          :label="t('group.addExpense')"
          :tooltip="t('group.addExpense')"
          tooltip-disabled
          shortcut="addExpense"
          data-test="add-expense"
        />
        <UDropdownMenu :items="otherAdditions" :content="{ align: 'end' }">
          <TooltipButton
            :icon="appIcons.otherAdditions"
            :tooltip="t('group.otherAdditions')"
            class="border-s border-inverted/20"
            data-test="other-additions"
          />
        </UDropdownMenu>
      </UFieldGroup>
    </template>
  </header>
</template>
