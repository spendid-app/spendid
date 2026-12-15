import {
  defineQueryOptions,
  useMutation,
  useQuery,
  useQueryCache,
  type DataStateStatus,
  type EntryKey,
} from "@pinia/colada";
import { archiveGroupMutation, listGroups, schemas, unarchiveGroupMutation, type GroupListItem } from "@spendid/client";
import type { Ref } from "vue";

/** Key of the list of every group of the account, all its pages read. */
const GROUP_LIST_KEY: EntryKey = ["groupList"];

/** Largest page the server returns, so that the list needs as few requests as possible. */
const GROUP_PAGE_LIMIT = schemas.zListGroupsQuery.shape.limit.unwrap().unwrap().maxValue ?? undefined;

/**
 * Reads the pages of `GET /v1/groups` from a cursor on, following it until the last page.
 *
 * @param signal - Aborts the pages not read yet once the query is cancelled.
 * @param cursor - Where the page starts; the first page without one.
 * @returns The groups of the account from the cursor on, in the order of the server.
 */
async function readGroupsFrom(signal: AbortSignal, cursor?: string): Promise<GroupListItem[]> {
  const { data } = await listGroups({ query: { limit: GROUP_PAGE_LIMIT, cursor }, signal, throwOnError: true });

  if (data.nextCursor === null) {
    return data.items;
  }

  return [...data.items, ...(await readGroupsFrom(signal, data.nextCursor))];
}

/** Every group of the account, which the sidebar, the overview and the group header share. */
const groupListQuery = defineQueryOptions({
  key: GROUP_LIST_KEY,
  query: async ({ signal }): Promise<GroupListItem[]> => await readGroupsFrom(signal),
});

/** The list of groups and the state of its read. */
interface GroupListState {
  groups: Ref<GroupListItem[] | undefined>;
  status: Ref<DataStateStatus>;
  refetch: () => Promise<unknown>;
}

/** Reads every group of the account, each with its summary. */
export function useGroupList(): GroupListState {
  const { data, status, refetch } = useQuery(groupListQuery);

  return { groups: data, status, refetch };
}

/** Archives and restores groups for the signed-in account only. */
interface GroupArchiving {
  setArchived: (groupId: string, archived: boolean) => void;
}

/** Archives and restores groups, then reads the list again. */
export function useGroupArchiving(): GroupArchiving {
  const cache = useQueryCache();

  async function refresh(): Promise<void> {
    await cache.invalidateQueries({ key: GROUP_LIST_KEY });
  }

  const archive = useMutation({ ...archiveGroupMutation(), onSettled: refresh });
  const restore = useMutation({ ...unarchiveGroupMutation(), onSettled: refresh });

  return {
    setArchived(groupId: string, archived: boolean): void {
      (archived ? archive : restore).mutate({ path: { groupId } });
    },
  };
}
