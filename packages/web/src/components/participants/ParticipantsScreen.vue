<script setup lang="ts">
  import type { DropdownMenuItem, FormSubmitEvent } from "@nuxt/ui";
  import UButton from "@nuxt/ui/components/Button.vue";
  import UDropdownMenu from "@nuxt/ui/components/DropdownMenu.vue";
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import type { Participant } from "@spendid/client";
  import { DEFAULT_SERVER_LIMITS } from "@spendid/shared";
  import { computed, reactive, shallowRef, useTemplateRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { useOwnerActions, useParticipantWrites } from "../../composables/groups/participantWrites";
  import { appIcons } from "../../config/icons";
  import { useServerInfo } from "../../queries/serverInfo";
  import type { LocalGroupView } from "../../sync/projection";
  import ParticipantName from "../ParticipantName.vue";
  import TooltipButton from "../TooltipButton.vue";
  import ConfirmModal from "./ConfirmModal.vue";
  import InvitationCard from "./InvitationCard.vue";
  import ParticipantNameModal, { type NamingMode } from "./ParticipantNameModal.vue";
  import { isNameTaken, participantListOf, type ParticipantRow } from "./participants";
  import { participantNameSchema, type ParticipantNameForm, type ParticipantNameValues } from "./schemas";

  const { view } = defineProps<{ view: LocalGroupView }>();

  const { t, locale } = useI18n();
  const { limits } = useServerInfo();

  const groupId = computed(() => view.group.id);
  const writes = useParticipantWrites(groupId);
  const ownerActions = useOwnerActions(groupId);

  const list = computed(() => participantListOf(view, locale.value));
  const owner = computed(() => view.group.role === "owner");
  const maxParticipants = computed(
    () => limits.value?.participantsPerGroup ?? DEFAULT_SERVER_LIMITS.participantsPerGroup,
  );
  /** The server counts archived participants too. */
  const full = computed(() => view.participants.length >= maxParticipants.value);

  const addState = reactive<ParticipantNameForm>({ name: "" });
  const addSchema = computed(() => participantNameSchema(t, (name) => isNameTaken(view.participants, name)));
  const addForm = useTemplateRef("addForm");

  /** The participant being named, and why. */
  const naming = shallowRef<{ participant: Participant; mode: NamingMode } | undefined>(undefined);
  /** The participant whose deletion waits for a confirmation. */
  const deleting = shallowRef<Participant | undefined>(undefined);
  /** The participant whose account waits to be removed from the group. */
  const removing = shallowRef<ParticipantRow | undefined>(undefined);

  async function add(event: FormSubmitEvent<ParticipantNameValues>): Promise<void> {
    await writes.add(event.data.name);
    addState.name = "";
    addForm.value?.clear();
  }

  async function saveName(participant: Participant, name: string): Promise<void> {
    const reactivating = naming.value?.mode === "reactivate";
    naming.value = undefined;
    await writes.rename(participant, name, reactivating);
  }

  /** Reactivates a participant, or asks for another name when an active participant has taken its own. */
  async function reactivate(participant: Participant): Promise<void> {
    if (isNameTaken(view.participants, participant.name, participant.id)) {
      naming.value = { participant, mode: "reactivate" };

      return;
    }

    await writes.setArchived(participant, false);
  }

  async function confirmDeletion(): Promise<void> {
    const participant = deleting.value;
    deleting.value = undefined;

    if (participant !== undefined) {
      await writes.remove(participant);
    }
  }

  async function confirmRemoval(): Promise<void> {
    const userId = removing.value?.userId ?? null;
    removing.value = undefined;

    if (userId !== null) {
      await ownerActions.removeMember(userId);
    }
  }

  async function regenerate(): Promise<void> {
    await ownerActions.regenerateInvitation();
  }

  /** What the line under a name says of the participant: its role, its account, whether it is archived. */
  function statusOf(row: ParticipantRow): string {
    const parts = [
      row.owner ? t("participants.status.owner") : undefined,
      row.userId === null ? t("participants.status.noAccount") : t("participants.status.linked"),
      row.participant.archived ? t("participants.status.archived") : undefined,
    ];

    return parts.filter((part) => part !== undefined).join(" · ");
  }

  /** Deletion item: refused, with its reason, for a participant that an expense uses. */
  function deletionItem(row: ParticipantRow): DropdownMenuItem {
    return {
      label: t("participants.delete"),
      icon: appIcons.deleteParticipant,
      color: "error",
      disabled: row.inUse,
      description: row.inUse ? t("participants.inUse") : undefined,
      onSelect: () => {
        deleting.value = row.participant;
      },
    };
  }

  /**
   * The actions of the menu of a participant.
   *
   * A participant linked to an account is neither archived nor deleted: the owner removes its account first.
   */
  function menuOf(row: ParticipantRow): DropdownMenuItem[] {
    const { participant } = row;

    if (row.userId !== null) {
      return owner.value && !row.me
        ? [
            {
              label: t("participants.removeAccount"),
              icon: appIcons.removeAccount,
              color: "error",
              onSelect: () => {
                removing.value = row;
              },
            },
          ]
        : [];
    }

    const archiving: DropdownMenuItem = participant.archived
      ? {
          label: t("participants.reactivate"),
          icon: appIcons.reactivateParticipant,
          onSelect: () => void reactivate(participant),
        }
      : {
          label: t("participants.archive"),
          icon: appIcons.archiveParticipant,
          description: t("participants.archiveHint"),
          onSelect: () => void writes.setArchived(participant, true),
        };

    return [archiving, deletionItem(row)];
  }

  const rowGroups = computed(() => [
    { key: "active", rows: list.value.active, title: undefined },
    { key: "archived", rows: list.value.archived, title: t("participants.archivedTitle") },
  ]);
</script>

<template>
  <div class="@container flex flex-col gap-8 p-4">
    <section :aria-label="t('group.participantsTitle')" class="flex flex-col gap-3">
      <template v-for="group in rowGroups" :key="group.key">
        <h3 v-if="group.title !== undefined && group.rows.length > 0" class="text-sm font-semibold text-muted">
          {{ group.title }}
        </h3>
        <ul
          v-if="group.rows.length > 0"
          class="flex flex-col divide-y divide-default"
          :data-test="`${group.key}-participants`"
        >
          <li
            v-for="row in group.rows"
            :key="row.participant.id"
            class="flex min-h-14 items-center gap-2 py-2"
            data-test="participant"
          >
            <div class="flex min-w-0 flex-1 flex-col">
              <ParticipantName :name="row.participant.name" :me="row.me" />
              <span class="truncate text-xs text-muted" data-test="participant-status">{{ statusOf(row) }}</span>
            </div>
            <TooltipButton
              :icon="appIcons.renameParticipant"
              :tooltip="t('participants.renameNamed', { name: row.participant.name })"
              color="neutral"
              variant="ghost"
              data-test="rename"
              @click="naming = { participant: row.participant, mode: 'rename' }"
            />
            <UDropdownMenu v-if="menuOf(row).length > 0" :items="menuOf(row)" :content="{ align: 'end' }">
              <TooltipButton
                :icon="appIcons.more"
                :tooltip="t('participants.actions', { name: row.participant.name })"
                color="neutral"
                variant="ghost"
                data-test="participant-actions"
              />
            </UDropdownMenu>
          </li>
        </ul>
      </template>

      <p v-if="full" class="text-sm text-muted" data-test="participants-full">
        {{ t("participants.full", { max: maxParticipants }) }}
      </p>
      <UForm
        v-else
        ref="addForm"
        :schema="addSchema"
        :state="addState"
        class="flex items-start gap-2"
        data-test="add-participant"
        @submit="add"
      >
        <UFormField name="name" required class="min-w-0 flex-1">
          <UInput
            v-model="addState.name"
            :placeholder="t('participants.namePlaceholder')"
            :aria-label="t('participants.newName')"
            class="w-full"
            data-test="new-participant-name"
          />
        </UFormField>
        <UButton type="submit" :icon="appIcons.addParticipant" :label="t('participants.add')" data-test="add" />
      </UForm>
    </section>

    <InvitationCard
      :group-title="view.group.title"
      :token="view.group.invitationToken"
      :owner="owner"
      :pending="ownerActions.pending.value"
      @regenerate="regenerate"
    />

    <ParticipantNameModal
      :participant="naming?.participant"
      :mode="naming?.mode ?? 'rename'"
      :participants="view.participants"
      @save="saveName"
      @close="naming = undefined"
    />
    <ConfirmModal
      :open="deleting !== undefined"
      :title="t('participants.deleteTitle', { name: deleting?.name ?? '' })"
      :description="t('participants.deleteDescription')"
      :confirm-label="t('participants.delete')"
      :confirm-icon="appIcons.deleteParticipant"
      destructive
      @confirm="confirmDeletion"
      @close="deleting = undefined"
    />
    <ConfirmModal
      :open="removing !== undefined"
      :title="t('participants.removeAccountTitle', { name: removing?.participant.name ?? '' })"
      :description="t('participants.removeAccountDescription')"
      :confirm-label="t('participants.removeAccount')"
      :confirm-icon="appIcons.removeAccount"
      destructive
      @confirm="confirmRemoval"
      @close="removing = undefined"
    />
  </div>
</template>
