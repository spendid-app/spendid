<script setup lang="ts">
  import UBadge from "@nuxt/ui/components/Badge.vue";
  import UPopover from "@nuxt/ui/components/Popover.vue";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { useServerInfo, type SignUpMode } from "../../queries/serverInfo";

  interface InstanceDetailsProps {
    /** Address of the server, which opens its capabilities. */
    instance: string;
  }

  type BadgeColor = "success" | "warning" | "error" | "neutral";

  /** What a capability of the server reads, and the color of its badge. */
  interface Capability {
    label: string;
    status: string;
    color: BadgeColor;
  }

  const SIGN_UP_COLORS: Record<SignUpMode, BadgeColor> = { open: "success", invite: "warning", closed: "error" };

  const { instance } = defineProps<InstanceDetailsProps>();

  const { t } = useI18n();
  const { signUpMode, sendsEmails } = useServerInfo();

  const capabilities = computed<Capability[]>(() => {
    if (signUpMode.value === undefined || sendsEmails.value === undefined) {
      return [];
    }

    return [
      {
        label: t("auth.instance.registration"),
        status: t(`auth.instance.status.${signUpMode.value}`),
        color: SIGN_UP_COLORS[signUpMode.value],
      },
      {
        label: t("auth.instance.emails"),
        status: t(`auth.instance.status.${sendsEmails.value ? "enabled" : "disabled"}`),
        color: sendsEmails.value ? "success" : "neutral",
      },
    ];
  });
</script>

<template>
  <!-- A hover on a computer, a tap on a touch screen: the details are information, which a tooltip never shows there. -->
  <UPopover v-if="capabilities.length > 0" mode="hover" enable-touch :content="{ side: 'top' }">
    <button type="button" class="cursor-help underline decoration-dotted underline-offset-2" data-test="instance-host">
      {{ instance }}
    </button>
    <template #content>
      <dl class="grid grid-cols-[auto_auto] items-center gap-x-4 gap-y-2 p-3 text-sm" data-test="instance-details">
        <template v-for="capability in capabilities" :key="capability.label">
          <dt class="text-muted">{{ capability.label }}</dt>
          <dd>
            <UBadge :color="capability.color" variant="subtle" size="sm" :label="capability.status" />
          </dd>
        </template>
      </dl>
    </template>
  </UPopover>
  <template v-else>{{ instance }}</template>
</template>
