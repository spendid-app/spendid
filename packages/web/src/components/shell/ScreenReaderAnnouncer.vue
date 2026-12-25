<script setup lang="ts">
  import { useAnnouncementStore, type AnnouncementUrgency } from "../../stores/announcements";

  const URGENCIES: readonly AnnouncementUrgency[] = ["assertive", "polite"];

  const store = useAnnouncementStore();
</script>

<template>
  <!--
    Empty until there is something to tell, as a screen reader may not notice a region inserted with its text. A dialog
    hides the rest of the page from it, but not an element with `aria-live`, here outside the page for that not to
    leave the page exposed too.
  -->
  <Teleport to="body">
    <div v-for="urgency in URGENCIES" :key="urgency" :aria-live="urgency" class="sr-only">
      <template v-for="announcement in store.announcements" :key="announcement.id">
        <p v-if="announcement.urgency === urgency">{{ announcement.text }}</p>
      </template>
    </div>
  </Teleport>
</template>
