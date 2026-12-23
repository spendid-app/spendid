import type { QueryCache } from "@pinia/colada";
import { listMembersQueryKey } from "@spendid/client";

/** What the keys of the member accounts of every group share. */
const MEMBER_PROFILES_KEY = listMembersQueryKey({ path: { groupId: "" } }).map(({ _id }) => ({ _id }));

/** Reads again the member accounts of the groups on screen, those of the other groups once they show. */
export async function invalidateMemberProfiles(cache: QueryCache): Promise<void> {
  await cache.invalidateQueries({ key: MEMBER_PROFILES_KEY });
}
