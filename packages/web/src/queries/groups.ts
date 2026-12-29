import {
  defineQueryOptions,
  useMutation,
  useQuery,
  useQueryCache,
  type DataStateStatus,
  type EntryKey,
  type QueryCache,
} from "@pinia/colada";
import {
  archiveGroupMutation,
  listGroups,
  schemas,
  unarchiveGroupMutation,
  type GroupListItem,
  type GroupPage,
} from "@spendid/client";
import { computed, type ComputedRef, type Ref } from "vue";
import { sendWithinRateLimit } from "../api/rateLimit";

/** Key of the list of every group of the account, all its pages read. */
const GROUP_LIST_KEY: EntryKey = ["groupList"];

/** Largest page the server returns, so that the list needs as few requests as possible. */
const GROUP_PAGE_LIMIT = schemas.zListGroupsQuery.shape.limit.unwrap().unwrap().maxValue ?? undefined;

/**
 * Reads every page of `GET /v1/groups`.
 *
 * @param signal - Aborts the pages not read yet once the query is cancelled.
 * @returns The groups of the account, in the order of the server.
 */
async function readGroups(signal: AbortSignal): Promise<GroupListItem[]> {
  const groups: GroupListItem[] = [];
  let cursor: string | undefined;

  do {
    const query = { limit: GROUP_PAGE_LIMIT, cursor };
    const { data }: { data: GroupPage } = await sendWithinRateLimit(
      async () => await listGroups({ query, signal, throwOnError: true }),
    );
    groups.push(...data.items);
    cursor = data.nextCursor ?? undefined;
  } while (cursor !== undefined);

  return groups;
}

/** Every group of the account, which the sidebar, the overview and the group header share. */
const groupListQuery = defineQueryOptions({
  key: GROUP_LIST_KEY,
  query: async ({ signal }): Promise<GroupListItem[]> => await readGroups(signal),
});

/** The list of groups and the state of its read. */
interface GroupListState {
  groups: Ref<GroupListItem[] | undefined>;
  status: Ref<DataStateStatus>;
  /** Whether a read is under way, the first one or a later one. */
  loading: Ref<boolean>;
  refetch: () => Promise<unknown>;
}

/** Reads every group of the account, each with its summary. */
export function useGroupList(): GroupListState {
  const { data, status, isLoading, refetch } = useQuery(groupListQuery);

  return { groups: data, status, loading: isLoading, refetch };
}

/** Reads the list of groups again, once a group was added or changed. */
export async function invalidateGroupList(cache: QueryCache): Promise<void> {
  await cache.invalidateQueries({ key: GROUP_LIST_KEY });
}

/** Archives and restores groups for the signed-in account only. */
interface GroupArchiving {
  /** Archives or restores a group; rejects when the server did not take it. */
  setArchived: (groupId: string, archived: boolean) => Promise<void>;
  /** Whether a request to archive or restore a group is under way. */
  isArchiving: ComputedRef<boolean>;
}

/** Archives and restores groups, then reads the list again, which nobody waits for: the server may make it wait. */
export function useGroupArchiving(): GroupArchiving {
  const cache = useQueryCache();

  function refresh(): void {
    void invalidateGroupList(cache).catch(() => undefined);
  }

  const archive = useMutation({ ...archiveGroupMutation(), onSettled: refresh });
  const restore = useMutation({ ...unarchiveGroupMutation(), onSettled: refresh });

  return {
    isArchiving: computed(() => archive.isLoading.value || restore.isLoading.value),
    async setArchived(groupId: string, archived: boolean): Promise<void> {
      await (archived ? archive : restore).mutateAsync({ path: { groupId } });
    },
  };
}
