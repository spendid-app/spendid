<script setup lang="ts">
  import { useI18n } from "vue-i18n";

  const { t } = useI18n();
</script>

<template>
  <!--
    The classes of a small subtle UBadge, written out: the lists draw it in many rows, which UBadge would slow. Its
    negative margin keeps it from making a line taller, so that a row with it keeps the height the list expects.
  -->
  <span
    class="-my-1 inline-flex items-center rounded-sm bg-primary/10 px-1.5 py-1 text-[10px]/3 font-medium text-primary ring ring-primary/25 ring-inset"
    data-test="me"
  >
    {{ t("participant.me") }}
  </span>
</template>
