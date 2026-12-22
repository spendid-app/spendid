<script setup lang="ts">
  import UButton from "@nuxt/ui/components/Button.vue";
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import URadioGroup from "@nuxt/ui/components/RadioGroup.vue";
  import USelect from "@nuxt/ui/components/Select.vue";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { useProfileWrites } from "../../composables/account/profileWrites";
  import { APP_LOCALES } from "../../config/i18n";
  import { appIcons } from "../../config/icons";
  import { localeAutonym } from "../../i18n";
  import { useProfile } from "../../queries/profile";
  import { useServerInfo } from "../../queries/serverInfo";
  import { THEME_PREFERENCES, usePreferencesStore, type LocalePreference } from "../../stores/preferences";

  /** A language the user can choose. */
  interface LanguageChoice {
    value: LocalePreference;
    label: string;
  }

  /** The names of the languages of the account and of this device, which differ. */
  interface LanguageGap {
    account: string;
    device: string;
  }

  const { t } = useI18n();
  const preferences = usePreferencesStore();
  const { sendsEmails } = useServerInfo();
  const { chooseLanguage, savingLanguage } = useProfileWrites();

  const { profile } = useProfile();

  /* The menu of the account changes this device only, and choosing again what a select shows says nothing. */
  const languageGap = computed<LanguageGap | undefined>(() => {
    const account = profile.value?.locale;
    const device = preferences.localeOf(preferences.localePreference);

    if (account === undefined || account === device) {
      return undefined;
    }

    const known = APP_LOCALES.find((locale) => locale === account);

    return { account: known === undefined ? account : localeAutonym(known), device: localeAutonym(device) };
  });

  const languages = computed<LanguageChoice[]>(() => [
    { value: "system", label: t("nav.browserLanguage") },
    ...APP_LOCALES.map((locale) => ({ value: locale, label: localeAutonym(locale) })),
  ]);
  const themes = computed(() => THEME_PREFERENCES.map((value) => ({ value, label: t(`nav.themes.${value}`) })));
</script>

<template>
  <section class="flex flex-col gap-4" aria-labelledby="account-preferences">
    <h2 id="account-preferences" class="font-semibold">{{ t("account.preferences") }}</h2>
    <UFormField :label="t('nav.language')" :help="sendsEmails === true ? t('account.languageHelp') : undefined">
      <USelect
        :model-value="preferences.localePreference"
        :items="languages"
        :loading="savingLanguage"
        :disabled="savingLanguage"
        class="w-full"
        data-test="language"
        @update:model-value="chooseLanguage"
      />
    </UFormField>
    <div v-if="languageGap !== undefined" class="flex flex-col items-start gap-2" data-test="language-gap">
      <p class="text-sm text-muted">{{ t("account.languageGap", { language: languageGap.account }) }}</p>
      <UButton
        :icon="appIcons.language"
        :label="t('account.languageApply', { language: languageGap.device })"
        :loading="savingLanguage"
        color="neutral"
        variant="outline"
        data-test="apply-language"
        @click="chooseLanguage(preferences.localePreference)"
      />
    </div>
    <URadioGroup
      v-model="preferences.theme"
      :items="themes"
      :legend="t('nav.theme')"
      orientation="horizontal"
      variant="table"
      indicator="hidden"
      data-test="theme"
    />
  </section>
</template>
