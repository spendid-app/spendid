<script setup lang="ts">
  import type { DropdownMenuItem, FormSubmitEvent } from "@nuxt/ui";
  import UAvatar from "@nuxt/ui/components/Avatar.vue";
  import UBadge from "@nuxt/ui/components/Badge.vue";
  import UDropdownMenu from "@nuxt/ui/components/DropdownMenu.vue";
  import UForm from "@nuxt/ui/components/Form.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import UInput from "@nuxt/ui/components/Input.vue";
  import USeparator from "@nuxt/ui/components/Separator.vue";
  import type { Participant } from "@spendid/client";
  import { DEFAULT_SERVER_LIMITS } from "@spendid/shared";
  import { computed, reactive, shallowRef, useTemplateRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { useRoute } from "vue-router";
  import { useMemberProfiles } from "../../composables/groups/memberProfiles";
  import { useOwnerActions, useOwnParticipant, useParticipantWrites } from "../../composables/groups/participantWrites";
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
  import {
    isNameTaken,
    memberRowsOf,
    participantListOf,
    type ParticipantRow,
  } from "../../domain/participants/participants";
  import {
    participantNameSchema,
    type ParticipantNameForm,
    type ParticipantNameValues,
  } from "../../domain/participants/schemas";

  const { view } = defineProps<{ view: LocalGroupView }>();

  const { t, locale } = useI18n();
  const { limits } = useServerInfo();
  const layout = useLayout();
  const route = useRoute();

  const groupId = computed(() => view.group.id);
  const writes = useParticipantWrites(groupId);
  const ownerActions = useOwnerActions(groupId);
  const ownParticipant = useOwnParticipant(groupId);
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

  /** What a dialog asks before an action, whose label, icon and color its button takes. */
  interface Confirmation {
    readonly title: string;
    readonly description: string;
    readonly action: RowAction;
  }

  /** The last confirmation asked for, which its dialog keeps showing while it closes. */
  const confirmation = shallowRef<Confirmation | undefined>(undefined);
  const confirming = shallowRef(false);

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

  /** The same action, which asks for a confirmation first. */
  function confirmed(action: RowAction, title: string, description: string): RowAction {
    return {
      ...action,
      run: () => {
        confirmation.value = { title, description, action };
        confirming.value = true;
      },
    };
  }

  /** Runs what was confirmed, once: the button can still be pressed while the dialog closes. */
  function confirm(): void {
    if (confirming.value) {
      confirming.value = false;
      confirmation.value?.action.run();
    }
  }

  /**
   * Removes an account from the group.
   *
   * @param linked - Whether a participant stays in the group after it.
   */
  function removalOfAccount(userId: string, name: string, linked: boolean): RowAction {
    return confirmed(
      {
        label: t("participants.removeAccount"),
        namedLabel: t("participants.removeAccountNamed", { name }),
        icon: appIcons.removeAccount,
        color: "error",
        run: () => void ownerActions.removeMember(userId),
      },
      t("participants.removeAccountTitle", { name }),
      t(linked ? "participants.removeAccountDescription" : "participants.removeMemberDescription"),
    );
  }

  /** Makes another member none of the participants, without taking their access away. */
  function unlinkingOfAccount(userId: string, name: string): RowAction {
    return confirmed(
      {
        label: t("participants.unlinkAccount"),
        namedLabel: t("participants.unlinkAccountNamed", { name }),
        icon: appIcons.unlinkMe,
        color: "neutral",
        run: () => void ownerActions.unlinkMember(userId),
      },
      t("participants.unlinkAccountTitle", { name }),
      t("participants.unlinkAccountDescription"),
    );
  }

  /** Makes the user none of the participants. */
  function unlinkingOf({ participant: { name } }: ParticipantRow): RowAction {
    return confirmed(
      {
        label: t("participants.unlink"),
        namedLabel: t("participants.unlinkNamed", { name }),
        icon: appIcons.unlinkMe,
        color: "neutral",
        run: () => void ownParticipant.unlink(),
      },
      t("participants.unlinkTitle", { name }),
      t("participants.unlinkDescription"),
    );
  }

  /** Makes a participant without an account the one of the user. */
  function linkingOf({ participant }: ParticipantRow): RowAction {
    return {
      label: t("participants.link"),
      namedLabel: t("participants.linkNamed", { name: participant.name }),
      icon: appIcons.selectMe,
      color: "neutral",
      run: () => void linkTo(participant),
    };
  }

  async function linkTo(participant: Participant): Promise<void> {
    if (!ownParticipant.pending.value) {
      await ownParticipant.link(participant.id);
    }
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
    const { name } = participant;

    return confirmed(
      {
        label: t("participants.delete"),
        namedLabel: t("participants.deleteNamed", { name }),
        icon: appIcons.deleteParticipant,
        color: "error",
        refusal: inUse ? t("participants.inUse") : undefined,
        run: () => void writes.remove(participant),
      },
      t("participants.deleteTitle", { name }),
      t("participants.deleteDescription"),
    );
  }

  /**
   * The actions on a participant, besides renaming it.
   *
   * A participant linked to an account is neither archived nor deleted: the owner unlinks or removes its account first,
   * or the user unlinks theirs. A user who is none of the participants can become an active one that has no account.
   */
  function actionsOf(row: ParticipantRow): RowAction[] {
    if (row.me) {
      return [unlinkingOf(row)];
    }

    const { participant, userId } = row;

    if (userId !== null) {
      return owner.value
        ? [unlinkingOfAccount(userId, participant.name), removalOfAccount(userId, participant.name, true)]
        : [];
    }

    const linkable = view.group.participantId === null && !participant.archived;

    return [...(linkable ? [linkingOf(row)] : []), archiving(row), deletion(row)];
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

  /** Members who are none of the participants, each with what the user can do with their account, if anything. */
  const otherMembers = computed(() =>
    memberRowsOf(view, profiles.value, locale.value, t("participants.unknownMember")).map((member) => ({
      member,
      removal: owner.value && !member.me ? removalOfAccount(member.userId, member.name, false) : undefined,
    })),
  );

  /** Archived participants close the list. */
  const rows = computed(() => [...list.value.active, ...list.value.archived]);
</script>

<template>
  <div class="@container flex flex-1 flex-col gap-3 p-4">
    <section :aria-label="t('group.sectionNames.participants')" class="flex flex-col gap-3">
      <!-- With a single list, the name of the screen already says what it holds. -->
      <h2 v-if="otherMembers.length > 0" class="font-semibold" data-test="participants-title">
        {{ t("group.sectionNames.participants") }}
      </h2>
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
              :name="row.participant.name"
              :profile="profiles.get(row.userId)"
            />
            <!-- Grey initials, a color that no account takes. -->
            <UAvatar v-else :alt="row.participant.name" aria-hidden="true" />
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
        <TooltipButton
          type="submit"
          :icon="appIcons.addParticipant"
          :tooltip="t('participants.add')"
          tooltip-disabled
          shortcut="submitForm"
          data-test="add"
        >
          <span class="@sm:hidden">{{ t("participants.addShort") }}</span>
          <span class="hidden @sm:inline">{{ t("participants.add") }}</span>
        </TooltipButton>
      </UForm>
    </section>

    <USeparator v-if="otherMembers.length > 0" data-test="members-separator" />

    <section v-if="otherMembers.length > 0" aria-labelledby="other-members-title" class="flex flex-col gap-1">
      <h2 id="other-members-title" class="font-semibold">{{ t("participants.otherMembers") }}</h2>
      <p class="text-sm text-muted">{{ t("participants.otherMembersHint") }}</p>
      <ul class="flex flex-col">
        <li
          v-for="{ member, removal } in otherMembers"
          :key="member.userId"
          class="flex min-h-14 items-center gap-2 py-2"
          data-test="other-member"
        >
          <MemberAvatar :user-id="member.userId" :name="member.name" :profile="profiles.get(member.userId)" />
          <span class="flex min-w-0 flex-1">
            <ParticipantName :name="member.name" :me="member.me" />
          </span>
          <UBadge v-if="member.owner" :label="t('participants.owner')" variant="soft" />
          <TooltipButton
            v-if="removal !== undefined"
            :icon="removal.icon"
            :tooltip="removal.namedLabel"
            :color="removal.color"
            variant="ghost"
            data-test="remove-member"
            @click="removal.run"
          />
        </li>
      </ul>
    </section>

    <!-- On a phone, the header does not offer to invite. The negative margins undo the padding of the screen. -->
    <div
      v-if="layout === 'phone'"
      class="sticky bottom-0 z-10 -mx-4 mt-auto -mb-4 border-t border-default bg-default px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
    >
      <TooltipButton
        :to="inviteLocation(route)"
        :icon="appIcons.invite"
        :label="t('group.invite')"
        :tooltip="t('group.invite')"
        tooltip-disabled
        shortcut="invite"
        aria-haspopup="dialog"
        color="neutral"
        variant="outline"
        block
        data-test="invite-from-participants"
      />
    </div>

    <ConfirmModal
      :open="confirming"
      :title="confirmation?.title ?? ''"
      :description="confirmation?.description ?? ''"
      :confirm-label="confirmation?.action.label ?? ''"
      :confirm-icon="confirmation?.action.icon ?? ''"
      :color="confirmation?.action.color === 'error' ? 'error' : 'primary'"
      @confirm="confirm"
      @close="confirming = false"
    />
  </div>
</template>
