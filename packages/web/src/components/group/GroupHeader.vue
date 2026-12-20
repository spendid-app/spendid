<script setup lang="ts">
  import UAvatar from "@nuxt/ui/components/Avatar.vue";
  import UAvatarGroup from "@nuxt/ui/components/AvatarGroup.vue";
  import type { DropdownMenuItem } from "@nuxt/ui";
  import UButton from "@nuxt/ui/components/Button.vue";
  import UDropdownMenu from "@nuxt/ui/components/DropdownMenu.vue";
  import UFieldGroup from "@nuxt/ui/components/FieldGroup.vue";
  import type { Group, Participant } from "@spendid/client";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import type { Layout } from "../../composables/shell/layout";
  import { HEADER_INITIALS_MAX } from "../../config/expenses";
  import { appIcons } from "../../config/icons";
  import { newExpenseLocation, ROUTE_NAMES, type GroupSection } from "../../router/names";
  import TooltipButton from "../TooltipButton.vue";

  interface GroupHeaderProps {
    group: Group;
    /** Active participants of the group. */
    participants: readonly Participant[];
    section: GroupSection;
    layout: Layout;
  }

  const { group, participants, section, layout } = defineProps<GroupHeaderProps>();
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
  const participantsLabel = computed(() => t("group.participants", participants.length));
  const otherAdditions = computed((): DropdownMenuItem[] => [
    {
      label: t("group.addReimbursement"),
      icon: appIcons.addReimbursement,
      to: newExpenseLocation(group.id, "reimbursement"),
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
      :to="{ name: ROUTE_NAMES.home }"
      :icon="appIcons.back"
      :tooltip="t('group.back')"
      color="neutral"
      variant="ghost"
    />
    <UAvatar
      :text="group.icon ?? undefined"
      :alt="group.title"
      size="lg"
      class="rounded-md"
      :ui="{ root: 'bg-transparent', fallback: 'text-2xl sm:text-3xl' }"
      aria-hidden="true"
    />
    <!-- Raised so that its letters, which sit low in their line box, look centred on the icon of the group. -->
    <h1 class="min-w-0 -translate-y-px truncate text-xl font-bold sm:-translate-y-0.5 sm:text-2xl">{{ title }}</h1>
    <span class="flex-1" />
    <template v-if="showsActions">
      <UButton
        :icon="phone ? appIcons.participants : undefined"
        :label="phone ? participants.length.toString() : participantsLabel"
        :aria-label="participantsLabel"
        :aria-haspopup="popup"
        color="neutral"
        variant="outline"
        @click="emit('openParticipants')"
      >
        <template v-if="!phone" #leading>
          <UAvatarGroup :max="HEADER_INITIALS_MAX" size="2xs" aria-hidden="true" data-test="initials">
            <UAvatar v-for="{ id, name } in participants" :key="id" :alt="name" />
          </UAvatarGroup>
        </template>
      </UButton>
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
      <!-- On a phone, the add button floats over the expenses. -->
      <UFieldGroup v-if="!phone">
        <UButton
          :to="newExpenseLocation(group.id)"
          :icon="appIcons.addExpense"
          :label="t('group.addExpense')"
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
