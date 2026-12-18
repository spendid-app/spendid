<script setup lang="ts">
  import { computed } from "vue";
  import { useRoute } from "vue-router";
  import GroupSectionContent from "../components/group/GroupSectionContent.vue";
  import { groupScreenOf } from "../router/groupScreen";
  import type { LocalGroupView } from "../sync/projection";

  const { view } = defineProps<{ view: LocalGroupView }>();

  const route = useRoute();

  const section = computed(() => groupScreenOf(route).section);
</script>

<template>
  <GroupSectionContent :section="section" :view="view" />
</template>
