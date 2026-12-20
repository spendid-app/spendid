<script setup lang="ts">
  import type { DropdownMenuItem } from "@nuxt/ui";
  import UButton from "@nuxt/ui/components/Button.vue";
  import UDropdownMenu from "@nuxt/ui/components/DropdownMenu.vue";
  import UTooltip from "@nuxt/ui/components/Tooltip.vue";
  import { useQuery } from "@pinia/colada";
  import { getProfileQuery } from "@spendid/client";
  import { computed, useTemplateRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import { usePreferenceMenus } from "../../composables/shell/preferenceMenus";
  import { useSession } from "../../composables/auth/session";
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
  const { data: profile } = useQuery(() => getProfileQuery());

  const displayName = computed(() => profile.value?.displayName);
  const trigger = useTemplateRef("trigger");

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
  <UDropdownMenu :items="items" :content="{ side, align: 'start', onPointerDownOutside, onCloseAutoFocus }">
    <UTooltip :text="t('nav.account')" :disabled="!compact">
      <UButton
        ref="trigger"
        data-account-menu
        color="neutral"
        variant="ghost"
        :avatar="{ alt: displayName, icon: displayName === undefined ? appIcons.account : undefined }"
        :label="compact ? undefined : (displayName ?? t('nav.account'))"
        :aria-label="t('nav.account')"
        :block="!compact"
        :ui="{
          base: ['h-10 px-2 data-[state=open]:bg-elevated', !compact && 'justify-start'],
          leadingAvatarSize: 'xs',
        }"
      />
    </UTooltip>
  </UDropdownMenu>
</template>
