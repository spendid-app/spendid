<script setup lang="ts">
  import { useProfile } from "../../queries/profile";
  import AppError from "../states/AppError.vue";
  import AppLoading from "../states/AppLoading.vue";
  import AboutSection from "./AboutSection.vue";
  import PreferencesSection from "./PreferencesSection.vue";
  import ProfileSection from "./ProfileSection.vue";
  import SecuritySection from "./SecuritySection.vue";

  const { profile, photoUrl, status, refetch } = useProfile();
</script>

<template>
  <div class="flex flex-col gap-6">
    <ProfileSection v-if="profile !== undefined" :profile="profile" :photo-url="photoUrl" />
    <AppError v-else-if="status === 'error'" @retry="refetch" />
    <AppLoading v-else />
    <PreferencesSection class="border-t border-default pt-6" />
    <SecuritySection class="border-t border-default pt-6" />
    <AboutSection class="border-t border-default pt-6" />
  </div>
</template>
