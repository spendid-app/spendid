<script setup lang="ts">
  import { useOnline } from "@vueuse/core";
  import { computed, shallowRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { useGroupDeparture } from "../../composables/groups/groupDeparture";
  import { useOwnerActions } from "../../composables/groups/participantWrites";
  import { appIcons } from "../../config/icons";
  import { succeeded } from "../../lib/requests";
  import { useGroupArchiving, useGroupList } from "../../queries/groups";
  import type { LocalGroupView } from "../../sync/projection";
  import ConfirmModal from "../ConfirmModal.vue";
  import TooltipButton from "../TooltipButton.vue";
  import DeleteGroupModal from "./DeleteGroupModal.vue";
  import TransferModal from "./TransferModal.vue";

  const { view } = defineProps<{ view: LocalGroupView }>();

  const { t } = useI18n();
  const groupId = computed(() => view.group.id);
  const { groups } = useGroupList();
  const { setArchived, isArchiving } = useGroupArchiving();
  const ownerActions = useOwnerActions(groupId);
  const departure = useGroupDeparture(groupId);
  /** Every action here goes to the server at once. A browser that says it is online may still not reach it. */
  const online = useOnline();

  /** What waits for a confirmation. */
  const confirming = shallowRef<"transfer" | "leave" | "delete" | undefined>(undefined);

  /** Archiving is outside the log of the group: the list of groups knows it, the local copy only as it was loaded. */
  const archived = computed(
    () => groups.value?.find(({ id }) => id === groupId.value)?.archived ?? view.group.archived,
  );
  const owner = computed(() => view.group.role === "owner");
  const others = computed(() =>
    view.memberships.filter(({ participantId }) => participantId !== view.group.participantId),
  );
  const leaveDescription = computed(() =>
    t(others.value.length === 0 ? "settings.leaveAsLast" : "settings.leaveDescription"),
  );

  /** An action on the group, shown as a row: what it does, or why it cannot be done, and its button. */
  interface GroupAction {
    readonly key: string;
    readonly title: string;
    readonly description: string;
    readonly label: string;
    readonly icon: string;
    readonly color: "error" | "neutral";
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
    color: "neutral",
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
    color: "neutral",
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
    color: "error",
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
    color: "error",
    loading: departure.pending.value,
    refusal: undefined,
    run: () => {
      confirming.value = "delete";
    },
  }));

  const actions = computed(() =>
    owner.value ? [archiving.value, transfer.value, leaving.value, deletion.value] : [archiving.value, leaving.value],
  );

  /** Why the button of an action cannot be used right now. */
  function blockOf({ refusal }: GroupAction): string | undefined {
    return online.value ? refusal : t("settings.offline");
  }

  function runUnlessBlocked(action: GroupAction): void {
    const { run } = action;

    if (blockOf(action) === undefined) {
      run();
    }
  }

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
      <li v-for="action in actions" :key="action.key" class="flex items-center gap-4 py-3">
        <div class="flex min-w-0 flex-1 flex-col">
          <span class="text-sm font-medium">{{ action.title }}</span>
          <span class="text-sm text-muted">{{ action.refusal ?? action.description }}</span>
        </div>
        <TooltipButton
          :icon="action.icon"
          :label="action.label"
          :tooltip="blockOf(action) ?? action.title"
          :tooltip-disabled="blockOf(action) === undefined"
          :color="action.color"
          :loading="action.loading"
          :aria-disabled="blockOf(action) !== undefined"
          variant="outline"
          :data-test="`${action.key}-group`"
          @click="runUnlessBlocked(action)"
        />
      </li>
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
