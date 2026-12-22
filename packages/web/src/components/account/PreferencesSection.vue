<script setup lang="ts">
  import UFormField from "@nuxt/ui/components/FormField.vue";
  import URadioGroup from "@nuxt/ui/components/RadioGroup.vue";
  import USelect from "@nuxt/ui/components/Select.vue";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { useProfileWrites } from "../../composables/account/profileWrites";
  import { APP_LOCALES } from "../../config/i18n";
  import { localeAutonym } from "../../i18n";
  import { useServerInfo } from "../../queries/serverInfo";
  import { THEME_PREFERENCES, usePreferencesStore, type LocalePreference } from "../../stores/preferences";

  /** A language the user can choose. */
  interface LanguageChoice {
    value: LocalePreference;
    label: string;
  }

  const { t } = useI18n();
  const preferences = usePreferencesStore();
  const { sendsEmails } = useServerInfo();
  const { chooseLanguage, savingLanguage } = useProfileWrites();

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
