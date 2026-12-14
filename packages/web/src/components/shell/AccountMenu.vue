<script setup lang="ts">
  import type { DropdownMenuItem } from "@nuxt/ui";
  import UButton from "@nuxt/ui/components/Button.vue";
  import UDropdownMenu from "@nuxt/ui/components/DropdownMenu.vue";
  import { useQuery } from "@pinia/colada";
  import { getProfileQuery } from "@spendid/client";
  import { computed, useTemplateRef } from "vue";
  import { useI18n } from "vue-i18n";
  import { APP_LOCALES } from "../../config/i18n";
  import { appIcons } from "../../config/icons";
  import { useSession } from "../../composables/session";
  import { localeAutonym } from "../../i18n";
  import { ROUTE_NAMES } from "../../router/names";
  import { THEME_PREFERENCES, usePreferencesStore, type LocalePreference } from "../../stores/preferences";

  interface AccountMenuProps {
    /** Shows the avatar alone, as in the icon rail. */
    compact?: boolean;
    /** Side of the trigger on which the menu opens. */
    side?: "top" | "right" | "bottom";
  }

  const { compact = false, side = "bottom" } = defineProps<AccountMenuProps>();

  const { t } = useI18n();
  const preferences = usePreferencesStore();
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

  function themeItem(theme: (typeof THEME_PREFERENCES)[number]): DropdownMenuItem {
    return {
      type: "checkbox",
      label: t(`nav.themes.${theme}`),
      checked: preferences.theme === theme,
      onUpdateChecked: (): void => {
        preferences.theme = theme;
      },
    };
  }

  function languageItem(choice: LocalePreference): DropdownMenuItem {
    return {
      type: "checkbox",
      label: choice === "system" ? t("nav.browserLanguage") : localeAutonym(choice),
      lang: choice === "system" ? undefined : choice,
      checked: preferences.localePreference === choice,
      onUpdateChecked: (): void => {
        preferences.localePreference = choice;
      },
    };
  }

  const items = computed<DropdownMenuItem[][]>(() => [
    [{ label: t("nav.accountSettings"), icon: appIcons.accountSettings, to: { name: ROUTE_NAMES.account } }],
    [
      { label: t("nav.theme"), icon: appIcons.theme, children: THEME_PREFERENCES.map(themeItem) },
      {
        label: t("nav.language"),
        icon: appIcons.language,
        children: [languageItem("system"), ...APP_LOCALES.map(languageItem)],
      },
    ],
    [{ label: t("nav.signOut"), icon: appIcons.signOut, onSelect: session.end }],
  ]);
</script>

<template>
  <UDropdownMenu :items="items" :content="{ side, align: 'start', onPointerDownOutside, onCloseAutoFocus }">
    <UButton
      ref="trigger"
      data-account-menu
      color="neutral"
      variant="ghost"
      :avatar="{ alt: displayName, icon: displayName === undefined ? appIcons.account : undefined }"
      :label="compact ? undefined : (displayName ?? t('nav.account'))"
      :aria-label="t('nav.account')"
      :block="!compact"
      :ui="{ base: ['h-10 px-2 data-[state=open]:bg-elevated', !compact && 'justify-start'], leadingAvatarSize: 'xs' }"
    />
  </UDropdownMenu>
</template>
