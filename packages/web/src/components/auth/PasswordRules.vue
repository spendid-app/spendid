<script setup lang="ts">
  import UIcon from "@nuxt/ui/components/Icon.vue";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { appIcons } from "../../config/icons";
  import { passwordRules } from "./validation";

  const { password } = defineProps<{ password: string }>();

  const { t } = useI18n();
  /**
   * Each rule, read again at each keystroke.
   *
   * The list is a polite live region, which announces a change without cutting the typing short.
   */
  const rules = computed(() => passwordRules(password));
</script>

<template>
  <ul aria-live="polite" class="flex flex-col gap-1" data-test="password-rules">
    <li
      v-for="rule in rules"
      :key="rule.key"
      class="flex items-center gap-1.5"
      :class="rule.met ? 'text-success' : 'text-error'"
      :data-met="rule.met"
    >
      <UIcon :name="rule.met ? appIcons.ruleMet : appIcons.ruleUnmet" class="size-4 shrink-0" />
      <span>{{ t(rule.key, rule.params) }}</span>
      <span class="sr-only">{{ t(rule.met ? "auth.passwordRules.met" : "auth.passwordRules.unmet") }}</span>
    </li>
  </ul>
</template>
