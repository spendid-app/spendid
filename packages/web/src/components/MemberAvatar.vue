<script setup lang="ts">
  import UAvatar from "@nuxt/ui/components/Avatar.vue";
  import type { MemberProfile } from "@spendid/client";
  import { computed, shallowRef, watch } from "vue";
  import { MEMBER_INITIALS_COLORS } from "../config/account";

  interface MemberAvatarProps {
    /** The account, whose identifier picks the color of its initials. */
    userId: string;
    /** The name whose initials show until the account is read. */
    name: string;
    /** The account as last read; without a photo, or when it cannot be loaded, the initials show. */
    profile?: MemberProfile | undefined;
  }

  const { userId, name, profile } = defineProps<MemberAvatarProps>();

  /** The same account always gets the same color, on every screen and every device. */
  const color = computed(() => {
    const sum = [...userId].reduce((total, character) => total + (character.codePointAt(0) ?? 0), 0);

    return MEMBER_INITIALS_COLORS[sum % MEMBER_INITIALS_COLORS.length];
  });

  const failed = shallowRef(false);
  const attempt = shallowRef(0);

  /*
   * Loads a photo that failed again once the account is read again, which gives a new object.
   *
   * The avatar would keep the initials as long as the address stays the same: a new one takes its place.
   */
  watch(
    () => profile,
    () => {
      if (failed.value) {
        failed.value = false;
        attempt.value += 1;
      }
    },
  );
</script>

<template>
  <UAvatar
    :key="attempt"
    :src="profile?.avatarUrl ?? undefined"
    :alt="profile?.displayName ?? name"
    :color="color"
    aria-hidden="true"
    data-test="member-avatar"
    @error="failed = true"
  />
</template>
