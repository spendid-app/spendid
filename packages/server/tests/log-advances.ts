import type { GroupLogListener } from "../src/models/group-log";

/** What a listener of the group logs was told after one write. */
type AnnouncedAdvance = {
  readonly groupId: string;
  readonly lastSeq: number;
  readonly formerMemberIds: readonly string[];
};

/** Listener of the group logs that keeps what it is told. */
export type RecordingListener = {
  readonly listener: GroupLogListener;
  readonly advances: AnnouncedAdvance[];
};

/**
 * Creates a listener of the group logs that records each advance it is told.
 *
 * @returns The listener, and the list it fills.
 */
export function recordingListener(): RecordingListener {
  const advances: AnnouncedAdvance[] = [];

  return {
    advances,
    listener: (groupId, lastSeq, formerMemberIds = []) => {
      advances.push({
        groupId,
        lastSeq,
        formerMemberIds,
      });
    },
  };
}

/** Listener of the group logs for a test that does not look at what it is told. */
export function ignoreLogAdvance(): void {
  // The test checks the write itself, not its announcement.
}
