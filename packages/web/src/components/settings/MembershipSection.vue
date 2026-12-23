<script setup lang="ts">
  import { computed, shallowRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { useGroupDeparture } from "../../composables/groups/groupDeparture";
  import { useOwnerActions } from "../../composables/groups/participantWrites";
  import { appIcons } from "../../config/icons";
  import { succeeded } from "../../lib/requests";
  import { useGroupArchiving, useGroupList } from "../../queries/groups";
  import type { LocalGroupView } from "../../sync/projection";
  import ActionRow from "../ActionRow.vue";
  import ConfirmModal from "../ConfirmModal.vue";
  import DeleteGroupModal from "./DeleteGroupModal.vue";
  import TransferModal from "./TransferModal.vue";

  const { view } = defineProps<{ view: LocalGroupView }>();

  const { t } = useI18n();
  const groupId = computed(() => view.group.id);
  const { groups } = useGroupList();
  const { setArchived, isArchiving } = useGroupArchiving();
  const ownerActions = useOwnerActions(groupId);
  const departure = useGroupDeparture(groupId);

  /** What waits for a confirmation. */
  const confirming = shallowRef<"transfer" | "leave" | "delete" | undefined>(undefined);

  /** Archiving is outside the log of the group: the list of groups knows it, the local copy only as it was loaded. */
  const archived = computed(
    () => groups.value?.find(({ id }) => id === groupId.value)?.archived ?? view.group.archived,
  );
  const owner = computed(() => view.group.role === "owner");
  const others = computed(() => view.memberships.filter(({ userId }) => userId !== view.group.userId));
  const leaveDescription = computed(() => {
    if (others.value.length === 0) {
      return t("settings.leaveAsLast");
    }

    return t(view.group.participantId === null ? "settings.leaveWithoutParticipant" : "settings.leaveDescription");
  });

  /** An action on the group, shown as a row. */
  interface GroupAction {
    readonly key: string;
    readonly title: string;
    readonly description: string;
    readonly label: string;
    readonly icon: string;
    readonly destructive: boolean;
    readonly loading: boolean;
    /** Why the action cannot be used. */
    readonly refusal: string | undefined;
    readonly run: () => void;
  }

  const archiving = computed((): GroupAction => ({
    key: "archive",
    title: t(archived.value ? "settings.restoreTitle" : "settings.archiveTitle"),
    description: t(archived.value ? "settings.restoreDescription" : "settings.archiveDescription"),
    label: t(archived.value ? "settings.restore" : "settings.archive"),
    icon: archived.value ? appIcons.restore : appIcons.archive,
    destructive: false,
    loading: isArchiving.value,
    refusal: undefined,
    run: () => void succeeded(setArchived(groupId.value, !archived.value)),
  }));

  const transfer = computed((): GroupAction => ({
    key: "transfer",
    title: t("settings.transferTitle"),
    description: t("settings.transferDescription"),
    label: t("settings.transfer"),
    icon: appIcons.transferOwnership,
    destructive: false,
    loading: ownerActions.pending.value,
    refusal: others.value.length === 0 ? t("settings.transferNobody") : undefined,
    run: () => {
      confirming.value = "transfer";
    },
  }));

  const leaving = computed((): GroupAction => ({
    key: "leave",
    title: t("settings.leaveTitle"),
    description: leaveDescription.value,
    label: t("settings.leave"),
    icon: appIcons.leaveGroup,
    destructive: true,
    loading: departure.pending.value,
    refusal: owner.value && others.value.length > 0 ? t("settings.leaveAsOwner") : undefined,
    run: () => {
      confirming.value = "leave";
    },
  }));

  const deletion = computed((): GroupAction => ({
    key: "delete",
    title: t("settings.deleteTitle"),
    description: t("settings.deleteDescription"),
    label: t("settings.delete"),
    icon: appIcons.deleteGroup,
    destructive: true,
    loading: departure.pending.value,
    refusal: undefined,
    run: () => {
      confirming.value = "delete";
    },
  }));

  const actions = computed(() =>
    owner.value ? [archiving.value, transfer.value, leaving.value, deletion.value] : [archiving.value, leaving.value],
  );

  async function confirmTransfer(userId: string): Promise<void> {
    confirming.value = undefined;
    await ownerActions.transferOwnership(userId);
  }

  async function confirmLeaving(): Promise<void> {
    confirming.value = undefined;
    await departure.leave();
  }

  async function confirmDeletion(): Promise<void> {
    confirming.value = undefined;
    await departure.remove();
  }
</script>

<template>
  <section class="flex min-w-0 flex-col gap-3" aria-labelledby="settings-actions">
    <h2 id="settings-actions" class="font-semibold">{{ t("settings.actions") }}</h2>
    <ul class="flex flex-col">
      <ActionRow
        v-for="action in actions"
        :key="action.key"
        :title="action.title"
        :description="action.description"
        :label="action.label"
        :icon="action.icon"
        :destructive="action.destructive"
        :loading="action.loading"
        :refusal="action.refusal"
        :button-test="`${action.key}-group`"
        @run="action.run"
      />
    </ul>

    <TransferModal
      :open="confirming === 'transfer'"
      :view="view"
      @transfer="confirmTransfer"
      @close="confirming = undefined"
    />
    <ConfirmModal
      :open="confirming === 'leave'"
      :title="t('settings.leaveQuestion', { title: view.group.title })"
      :description="leaveDescription"
      :confirm-label="t('settings.leave')"
      :confirm-icon="appIcons.leaveGroup"
      destructive
      @confirm="confirmLeaving"
      @close="confirming = undefined"
    />
    <DeleteGroupModal
      :open="confirming === 'delete'"
      :group-title="view.group.title"
      @delete="confirmDeletion"
      @close="confirming = undefined"
    />
  </section>
</template>
