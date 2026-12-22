<script setup lang="ts">
  import UBadge from "@nuxt/ui/components/Badge.vue";
  import UPopover from "@nuxt/ui/components/Popover.vue";
  import { useServerCapabilities } from "../../composables/server/capabilities";

  interface InstanceDetailsProps {
    instance: string;
  }

  const { instance } = defineProps<InstanceDetailsProps>();

  const capabilities = useServerCapabilities();
</script>

<template>
  <UPopover v-if="capabilities.length > 0" mode="hover" enable-touch :content="{ side: 'top' }">
    <button type="button" class="cursor-help underline decoration-dotted underline-offset-2" data-test="instance-host">
      {{ instance }}
    </button>
    <template #content>
      <dl class="grid grid-cols-[auto_auto] items-center gap-x-4 gap-y-2 p-3 text-sm" data-test="instance-details">
        <template v-for="capability in capabilities" :key="capability.label">
          <dt class="text-muted">{{ capability.label }}</dt>
          <dd>
            <UBadge :color="capability.color" variant="subtle" :label="capability.status" />
          </dd>
        </template>
      </dl>
    </template>
  </UPopover>
  <template v-else>{{ instance }}</template>
</template>
