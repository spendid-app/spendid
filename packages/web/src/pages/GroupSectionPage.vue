<script setup lang="ts">
  import { computed } from "vue";
  import { useRoute } from "vue-router";
  import GroupSectionContent from "../components/group/GroupSectionContent.vue";

  const route = useRoute();

  const section = computed(() => route.meta.groupSection ?? "expenses");
</script>

<template>
  <GroupSectionContent :section="section" />
</template>
