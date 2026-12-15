<script setup lang="ts">
  import UDropdownMenu from "@nuxt/ui/components/DropdownMenu.vue";
  import ULink from "@nuxt/ui/components/Link.vue";
  import UPopover from "@nuxt/ui/components/Popover.vue";
  import USeparator from "@nuxt/ui/components/Separator.vue";
  import { I18nT, useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import { DOCUMENTATION_URL, REPOSITORY_URL, releaseUrl } from "../../config/links";
  import { usePreferenceMenus } from "../../composables/preferenceMenus";
  import { useServerInfo } from "../../queries/serverInfo";
  import TooltipButton from "../TooltipButton.vue";

  const { t } = useI18n();
  const { version, signUpMode, sendsEmails } = useServerInfo();
  const { themeItems, languageItems } = usePreferenceMenus();

  /** Names the instance, so that a user of several servers knows which one they sign in to. */
  const instance = window.location.host;
</script>

<template>
  <footer class="flex flex-col items-center gap-2 px-4 py-4">
    <div class="flex items-center gap-1">
      <UDropdownMenu :items="themeItems" :content="{ side: 'top' }">
        <TooltipButton color="neutral" variant="ghost" :icon="appIcons.theme" :tooltip="t('nav.theme')" />
      </UDropdownMenu>
      <UDropdownMenu :items="languageItems" :content="{ side: 'top' }">
        <TooltipButton color="neutral" variant="ghost" :icon="appIcons.language" :tooltip="t('nav.language')" />
      </UDropdownMenu>
      <USeparator orientation="vertical" class="mx-1 h-5" data-test="footer-separator" />
      <TooltipButton
        color="neutral"
        variant="ghost"
        :icon="appIcons.repository"
        :to="REPOSITORY_URL"
        target="_blank"
        :tooltip="t('auth.repository')"
      />
      <TooltipButton
        color="neutral"
        variant="ghost"
        :icon="appIcons.documentation"
        :to="DOCUMENTATION_URL"
        target="_blank"
        :tooltip="t('auth.documentation')"
      />
    </div>
    <div class="flex items-center gap-1 text-sm text-muted" data-test="instance">
      <I18nT v-if="version !== undefined" keypath="auth.instanceVersion" tag="p" scope="global">
        <template #instance>{{ instance }}</template>
        <template #version>
          <ULink :to="releaseUrl(version)" target="_blank" class="underline hover:text-default">{{ version }}</ULink>
        </template>
      </I18nT>
      <p v-else>{{ instance }}</p>
      <UPopover v-if="signUpMode !== undefined && sendsEmails !== undefined">
        <TooltipButton
          color="neutral"
          variant="link"
          size="xs"
          :icon="appIcons.info"
          :tooltip="t('auth.instance.details')"
        />
        <template #content>
          <ul class="flex max-w-64 flex-col gap-1 p-3 text-sm" data-test="instance-details">
            <li>{{ t(`auth.instance.registration.${signUpMode}`) }}</li>
            <li>{{ sendsEmails ? t("auth.instance.emailsSent") : t("auth.instance.emailsNotSent") }}</li>
          </ul>
        </template>
      </UPopover>
    </div>
  </footer>
</template>
