<script setup lang="ts">
  import type { DropdownMenuItem } from "@nuxt/ui";
  import UAvatar from "@nuxt/ui/components/Avatar.vue";
  import UButton from "@nuxt/ui/components/Button.vue";
  import UDropdownMenu from "@nuxt/ui/components/DropdownMenu.vue";
  import UTooltip from "@nuxt/ui/components/Tooltip.vue";
  import { computed, shallowRef, useTemplateRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import { usePreferenceMenus } from "../../composables/shell/preferenceMenus";
  import { useSession } from "../../composables/auth/session";
  import { useProfile } from "../../queries/profile";
  import { ROUTE_NAMES } from "../../router/names";

  interface AccountMenuProps {
    /** Shows the avatar alone, as in the icon rail. */
    compact?: boolean;
    /** Side of the trigger on which the menu opens. */
    side?: "top" | "right" | "bottom";
  }

  const { compact = false, side = "bottom" } = defineProps<AccountMenuProps>();

  const { t } = useI18n();
  const { themeItems, languageItems } = usePreferenceMenus();
  const session = useSession();
  const { profile, photoUrl } = useProfile();

  const displayName = computed(() => profile.value?.displayName);
  const trigger = useTemplateRef("trigger");
  const open = shallowRef(false);

  /*
   * The menu returns the focus to its button when closed with the keyboard or one of its items.
   *
   * It does not after a click outside, which would leave the focus nowhere.
   */
  let closedFromOutside = false;

  function onPointerDownOutside(): void {
    closedFromOutside = true;
  }

  function onCloseAutoFocus(): void {
    const button: unknown = trigger.value?.$el;

    if (closedFromOutside && button instanceof HTMLElement) {
      button.focus();
    }

    closedFromOutside = false;
  }

  const items = computed<DropdownMenuItem[][]>(() => [
    [{ label: t("nav.accountSettings"), icon: appIcons.accountSettings, to: { name: ROUTE_NAMES.account } }],
    [
      { label: t("nav.theme"), icon: appIcons.theme, children: themeItems.value },
      {
        label: t("nav.language"),
        icon: appIcons.language,
        children: languageItems.value,
      },
    ],
    [{ label: t("nav.signOut"), icon: appIcons.signOut, onSelect: session.end }],
  ]);
</script>

<template>
  <UDropdownMenu
    v-model:open="open"
    :items="items"
    :content="{ side, align: 'start', onPointerDownOutside, onCloseAutoFocus }"
  >
    <UTooltip :text="t('nav.account')" :disabled="!compact">
      <UButton
        ref="trigger"
        data-account-menu
        color="neutral"
        variant="ghost"
        :aria-label="compact ? t('nav.account') : undefined"
        :block="!compact"
        :ui="{ base: [compact ? 'h-10 px-2' : 'h-14 justify-start gap-3 px-2', open && 'bg-elevated'] }"
        @contextmenu.prevent="open = true"
      >
        <!-- Hidden, as its initials or its photo would repeat the name beside it. -->
        <template #leading>
          <UAvatar
            :src="photoUrl"
            :alt="displayName"
            :icon="displayName === undefined ? appIcons.account : undefined"
            :size="compact ? 'xs' : 'md'"
            class="shrink-0"
            aria-hidden="true"
          />
        </template>
        <template v-if="!compact" #default>
          <span class="flex min-w-0 flex-col text-start">
            <span class="truncate">{{ displayName ?? t("nav.account") }}</span>
            <span v-if="profile !== undefined" class="truncate text-xs font-normal text-muted">{{
              profile.email
            }}</span>
          </span>
        </template>
      </UButton>
    </UTooltip>
  </UDropdownMenu>
</template>
