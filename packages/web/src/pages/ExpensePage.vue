<script setup lang="ts">
  import { useRoute } from "vue-router";
  import ExpenseView from "../components/group/ExpenseView.vue";
  import { expenseScreenKey } from "../router/groupScreen";
  import type { LocalGroupView } from "../sync/projection";

  const { view } = defineProps<{ view: LocalGroupView }>();

  const route = useRoute();
</script>

<template>
  <ExpenseView :key="expenseScreenKey(route)" :view="view" />
</template>
