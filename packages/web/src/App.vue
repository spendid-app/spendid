<script setup lang="ts">
import UApp from "@nuxt/ui/components/App.vue";
import { RouterView } from "vue-router";
import ApiErrorAlert from "./components/ApiErrorAlert.vue";
</script>

<template>
  <UApp>
    <ApiErrorAlert />
    <RouterView />
  </UApp>
</template>
