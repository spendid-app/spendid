<script setup lang="ts">
  import UBadge from "@nuxt/ui/components/Badge.vue";
  import ULink from "@nuxt/ui/components/Link.vue";
  import type { ServerInfo } from "@spendid/client";
  import { BYTES_PER_MIB } from "@spendid/shared";
  import { computed } from "vue";
  import { useI18n } from "vue-i18n";
  import { useServerCapabilities, type Capability } from "../../composables/server/capabilities";
  import { releaseUrl } from "../../config/links";
  import { useServerInfo } from "../../queries/serverInfo";

  /** A limit of the instance. */
  interface Limit {
    label: string;
    value: string;
  }

  type PushProvider = ServerInfo["pushProviders"][number];

  const { t, locale } = useI18n();
  const { version, limits, pushProviders } = useServerInfo();
  const sharedCapabilities = useServerCapabilities();

  /** Where the server is, so that a user of several servers knows which one they use. */
  const address = window.location.origin;

  function pushProviderName(provider: PushProvider): string {
    switch (provider) {
      case "webpush":
        return t("account.server.pushProviders.webpush");
      case "unifiedpush":
        return t("account.server.pushProviders.unifiedpush");
      case "fcm":
        return t("account.server.pushProviders.fcm");
      default:
        return provider;
    }
  }

  function pushCapability(providers: PushProvider[]): Capability {
    const offered = providers.length > 0;

    return {
      label: t("account.server.push"),
      status: offered ? providers.map(pushProviderName).join(", ") : t("auth.instance.status.disabled"),
      color: offered ? "success" : "warning",
    };
  }

  const capabilities = computed<Capability[]>(() =>
    pushProviders.value === undefined
      ? sharedCapabilities.value
      : [...sharedCapabilities.value, pushCapability(pushProviders.value)],
  );

  const limitRows = computed<Limit[]>(() => {
    if (limits.value === undefined) {
      return [];
    }

    const { participantsPerGroup, expensesPerGroup, categoriesPerGroup, photosPerExpense, photoBytes } = limits.value;
    const number = new Intl.NumberFormat(locale.value, { maximumFractionDigits: 1 });

    return [
      { label: t("account.server.participantsPerGroup"), value: number.format(participantsPerGroup) },
      { label: t("account.server.expensesPerGroup"), value: number.format(expensesPerGroup) },
      { label: t("account.server.categoriesPerGroup"), value: number.format(categoriesPerGroup) },
      { label: t("account.server.photosPerExpense"), value: number.format(photosPerExpense) },
      {
        label: t("account.server.photoSize"),
        value: t("account.server.mebibytes", { size: number.format(photoBytes / BYTES_PER_MIB) }),
      },
    ];
  });
</script>

<template>
  <div class="flex flex-col gap-4">
    <dl class="flex flex-col gap-3">
      <div>
        <dt class="text-sm text-muted">{{ t("account.server.address") }}</dt>
        <dd class="text-base font-semibold break-all" data-test="server-address">{{ address }}</dd>
      </div>
      <div v-if="version !== undefined">
        <dt class="text-sm text-muted">{{ t("account.server.version") }}</dt>
        <dd class="text-base font-semibold" data-test="server-version">
          <ULink :to="releaseUrl(version)" target="_blank" class="text-default underline hover:text-primary">
            {{ version }}
          </ULink>
        </dd>
      </div>
    </dl>

    <section
      v-if="capabilities.length > 0"
      class="flex flex-col gap-2 border-t border-default pt-4"
      aria-labelledby="server-capabilities"
    >
      <h2 id="server-capabilities" class="font-semibold">{{ t("account.server.capabilities") }}</h2>
      <dl class="flex flex-col gap-2 text-sm" data-test="server-capabilities">
        <div v-for="capability in capabilities" :key="capability.label" class="flex items-center justify-between gap-4">
          <dt class="text-muted">{{ capability.label }}</dt>
          <dd><UBadge :color="capability.color" variant="subtle" :label="capability.status" /></dd>
        </div>
      </dl>
    </section>

    <section
      v-if="limitRows.length > 0"
      class="flex flex-col gap-2 border-t border-default pt-4"
      aria-labelledby="server-limits"
    >
      <h2 id="server-limits" class="font-semibold">{{ t("account.server.limits") }}</h2>
      <dl class="flex flex-col gap-2 text-sm" data-test="server-limits">
        <div v-for="limit in limitRows" :key="limit.label" class="flex items-center justify-between gap-4">
          <dt class="text-muted">{{ limit.label }}</dt>
          <dd class="font-medium">{{ limit.value }}</dd>
        </div>
      </dl>
    </section>
  </div>
</template>
