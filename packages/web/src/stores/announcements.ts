import { defineStore } from "pinia";
import { shallowRef, type ShallowRef } from "vue";

/** How urgently a screen reader tells a message: at once, or after what it is reading. */
export type AnnouncementUrgency = "assertive" | "polite";

/** A message for a screen reader, on the page for as long as it takes to notice it. */
interface Announcement {
  readonly id: number;
  readonly text: string;
  readonly urgency: AnnouncementUrgency;
}

/** State and actions of {@link useAnnouncementStore}. */
interface AnnouncementStore {
  announcements: ShallowRef<readonly Announcement[]>;
  announce: (text: string, urgency: AnnouncementUrgency) => void;
}

/** Milliseconds that a message stays in its live region, for nobody to come across it later as a text of the page. */
const ANNOUNCEMENT_DURATION_MS = 5000;

/** Holds the messages that `ScreenReaderAnnouncer` tells to the screen readers. */
export const useAnnouncementStore = defineStore("announcements", function announcementStore(): AnnouncementStore {
  const announcements = shallowRef<readonly Announcement[]>([]);
  let lastId = 0;

  function announce(text: string, urgency: AnnouncementUrgency): void {
    lastId += 1;
    const id = lastId;
    announcements.value = [...announcements.value, { id, text, urgency }];
    setTimeout(() => {
      announcements.value = announcements.value.filter((announcement) => announcement.id !== id);
    }, ANNOUNCEMENT_DURATION_MS);
  }

  return { announcements, announce };
});
