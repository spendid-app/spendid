<script setup lang="ts">
  import UAvatar from "@nuxt/ui/components/Avatar.vue";
  import { computed } from "vue";
  import { MEMBER_INITIALS_COLORS } from "../config/account";

  interface MemberAvatarProps {
    /** The account, whose identifier picks the color of its initials. */
    userId: string;
    /** The name whose initials stand for a missing photo. */
    name: string;
    /** Address of the photo; without one, or when it cannot be loaded, the initials show. */
    src?: string | null | undefined;
  }

  const { userId, name, src } = defineProps<MemberAvatarProps>();

  /** The same account always gets the same color, on every screen and every device. */
  const color = computed(() => {
    const sum = [...userId].reduce((total, character) => total + (character.codePointAt(0) ?? 0), 0);

    return MEMBER_INITIALS_COLORS[sum % MEMBER_INITIALS_COLORS.length];
  });
</script>

<template>
  <UAvatar :src="src ?? undefined" :alt="name" :color="color" aria-hidden="true" data-test="member-avatar" />
</template>
