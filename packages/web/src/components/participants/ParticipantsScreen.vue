<script setup lang="ts">
  import type { DropdownMenuItem, FormSubmitEvent } from "@nuxt/ui";
  import UBadge from "@nuxt/ui/components/Badge.vue";
  import UButton from "@nuxt/ui/components/Button.vue";
  import UDropdownMenu from "@nuxt/ui/components/DropdownMenu.vue";
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import type { Participant } from "@spendid/client";
  import { DEFAULT_SERVER_LIMITS } from "@spendid/shared";
  import { computed, reactive, shallowRef, useTemplateRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { useRoute } from "vue-router";
  import { useMemberProfiles } from "../../composables/groups/memberProfiles";
  import { useOwnerActions, useParticipantWrites } from "../../composables/groups/participantWrites";
  import { useLayout } from "../../composables/shell/layout";
  import { appIcons } from "../../config/icons";
  import { useServerInfo } from "../../queries/serverInfo";
  import { inviteLocation } from "../../router/names";
  import type { LocalGroupView } from "../../sync/projection";
  import MemberAvatar from "../MemberAvatar.vue";
  import ParticipantName from "../ParticipantName.vue";
  import TooltipButton from "../TooltipButton.vue";
  import ConfirmModal from "../ConfirmModal.vue";
  import ParticipantNameEditor, { type NamingMode } from "./ParticipantNameEditor.vue";
  import { isNameTaken, participantListOf, type ParticipantRow } from "./participants";
  import { participantNameSchema, type ParticipantNameForm, type ParticipantNameValues } from "./schemas";

  const { view } = defineProps<{ view: LocalGroupView }>();

  const { t, locale } = useI18n();
  const { limits } = useServerInfo();
  const layout = useLayout();
  const route = useRoute();

  const groupId = computed(() => view.group.id);
  const writes = useParticipantWrites(groupId);
  const ownerActions = useOwnerActions(groupId);
  const { profiles } = useMemberProfiles(() => view);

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
    if (await writes.add(event.data.name)) {
      addState.name = "";
      addForm.value?.clear();
    }
  }

  async function saveName(participant: Participant, name: string): Promise<void> {
    const reactivating = naming.value?.mode === "reactivate";

    /* The editor keeps the name that could not be written, and another one opened meanwhile stays open. */
    if ((await writes.rename(participant, name, reactivating)) && naming.value?.participant.id === participant.id) {
      naming.value = undefined;
    }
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

  /** An action on a participant, shown as a button of its row or as an item of its menu. */
  interface RowAction {
    readonly label: string;
    /** The label with the name of the participant, for a button that shows no text. */
    readonly namedLabel: string;
    readonly icon: string;
    readonly color: "error" | "neutral";
    /** Why the action cannot be used on this participant. */
    readonly refusal?: string | undefined;
    /** What the action does, under its label in the menu. */
    readonly hint?: string | undefined;
    readonly run: () => void;
  }

  function removalOfAccount(row: ParticipantRow): RowAction {
    return {
      label: t("participants.removeAccount"),
      namedLabel: t("participants.removeAccountNamed", { name: row.participant.name }),
      icon: appIcons.removeAccount,
      color: "error",
      run: () => {
        removing.value = row;
      },
    };
  }

  function archiving({ participant }: ParticipantRow): RowAction {
    const { name } = participant;

    return participant.archived
      ? {
          label: t("participants.reactivate"),
          namedLabel: t("participants.reactivateNamed", { name }),
          icon: appIcons.reactivateParticipant,
          color: "neutral",
          run: () => void reactivate(participant),
        }
      : {
          label: t("participants.archive"),
          namedLabel: t("participants.archiveNamed", { name }),
          icon: appIcons.archiveParticipant,
          color: "neutral",
          hint: t("participants.archiveHint"),
          run: () => void writes.setArchived(participant, true),
        };
  }

  /** Deletion is refused, with its reason, for a participant that an expense uses. */
  function deletion({ participant, inUse }: ParticipantRow): RowAction {
    return {
      label: t("participants.delete"),
      namedLabel: t("participants.deleteNamed", { name: participant.name }),
      icon: appIcons.deleteParticipant,
      color: "error",
      refusal: inUse ? t("participants.inUse") : undefined,
      run: () => {
        deleting.value = participant;
      },
    };
  }

  /**
   * The actions on a participant, besides renaming it.
   *
   * A participant linked to an account is neither archived nor deleted: the owner removes its account first.
   */
  function actionsOf(row: ParticipantRow): RowAction[] {
    if (row.userId !== null) {
      return owner.value && !row.me ? [removalOfAccount(row)] : [];
    }

    return [archiving(row), deletion(row)];
  }

  function runUnlessRefused({ refusal, run }: RowAction): void {
    if (refusal === undefined) {
      run();
    }
  }

  function menuOf(row: ParticipantRow): DropdownMenuItem[] {
    return actionsOf(row).map(({ label, icon, color, refusal, hint, run }) => ({
      label,
      icon,
      color: color === "error" ? color : undefined,
      disabled: refusal !== undefined,
      description: refusal ?? hint,
      onSelect: run,
    }));
  }

  /** Who is behind a linked participant: the name of the account, or that it has one until the name is known. */
  function accountLabel(userId: string): string {
    const displayName = profiles.value.get(userId)?.displayName;

    return displayName === undefined ? t("participants.linked") : t("participants.linkedTo", { name: displayName });
  }

  /** Archived participants close the list. */
  const rows = computed(() => [...list.value.active, ...list.value.archived]);
</script>

<template>
  <div class="@container flex flex-1 flex-col gap-3 p-4">
    <section :aria-label="t('group.sectionNames.participants')" class="flex flex-col gap-3">
      <ul class="flex flex-col">
        <li
          v-for="row in rows"
          :key="row.participant.id"
          class="flex min-h-14 items-center gap-2 py-2"
          data-test="participant"
        >
          <ParticipantNameEditor
            v-if="naming?.participant.id === row.participant.id"
            :participant="row.participant"
            :mode="naming.mode"
            :participants="view.participants"
            @save="saveName"
            @cancel="naming = undefined"
          />
          <template v-else>
            <MemberAvatar
              v-if="row.userId !== null"
              :user-id="row.userId"
              :name="profiles.get(row.userId)?.displayName ?? row.participant.name"
              :src="profiles.get(row.userId)?.avatarUrl"
            />
            <!-- Keeps the names in line with those of the participants linked to an account. -->
            <span v-else class="size-8 shrink-0" aria-hidden="true" />
            <div class="flex min-w-0 flex-1 flex-col" data-test="participant-label">
              <ParticipantName :name="row.participant.name" :me="row.me" />
              <span v-if="row.userId !== null" class="truncate text-xs text-muted" data-test="participant-account">
                {{ accountLabel(row.userId) }}
              </span>
            </div>
            <UBadge v-if="row.owner" :label="t('participants.owner')" variant="soft" />
            <UBadge
              v-if="row.participant.archived"
              :label="t('participants.archived')"
              color="warning"
              variant="soft"
            />
            <TooltipButton
              :icon="appIcons.renameParticipant"
              :tooltip="t('participants.renameNamed', { name: row.participant.name })"
              color="neutral"
              variant="ghost"
              data-test="rename"
              @click="naming = { participant: row.participant, mode: 'rename' }"
            />
            <template v-if="actionsOf(row).length > 0">
              <!-- With room, the actions are buttons of the row; without, they are in a menu. -->
              <div class="hidden gap-2 @sm:flex">
                <TooltipButton
                  v-for="action in actionsOf(row)"
                  :key="action.label"
                  :icon="action.icon"
                  :tooltip="action.refusal ?? action.namedLabel"
                  :color="action.color"
                  :aria-disabled="action.refusal !== undefined"
                  variant="ghost"
                  @click="runUnlessRefused(action)"
                />
              </div>
              <div class="@sm:hidden">
                <UDropdownMenu :items="menuOf(row)" :content="{ align: 'end' }">
                  <TooltipButton
                    :icon="appIcons.more"
                    :tooltip="t('participants.actions', { name: row.participant.name })"
                    color="neutral"
                    variant="ghost"
                    data-test="participant-actions"
                  />
                </UDropdownMenu>
              </div>
            </template>
          </template>
        </li>
      </ul>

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
        <UFormField name="name" class="min-w-0 flex-1">
          <UInput
            v-model="addState.name"
            :placeholder="t('participants.namePlaceholder')"
            :aria-label="t('participants.newName')"
            class="w-full"
            data-test="new-participant-name"
          />
        </UFormField>
        <UButton type="submit" :icon="appIcons.addParticipant" data-test="add">
          <span class="@sm:hidden">{{ t("participants.addShort") }}</span>
          <span class="hidden @sm:inline">{{ t("participants.add") }}</span>
        </UButton>
      </UForm>
    </section>

    <!-- On a phone, the header does not offer to invite. The negative margins undo the padding of the screen. -->
    <div
      v-if="layout === 'phone'"
      class="sticky bottom-0 z-10 -mx-4 mt-auto -mb-4 border-t border-default bg-default px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
    >
      <UButton
        :to="inviteLocation(route)"
        :icon="appIcons.invite"
        :label="t('group.invite')"
        aria-haspopup="dialog"
        color="neutral"
        variant="outline"
        block
        data-test="invite-from-participants"
      />
    </div>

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
