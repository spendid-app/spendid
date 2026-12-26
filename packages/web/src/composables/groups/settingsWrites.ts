import type { Category, Group } from "@spendid/client";
import { v7 as uuidv7 } from "uuid";
import type { MaybeRefOrGetter } from "vue";
import type { LocalChange } from "../../sync/mutations";
import { useGroupWrites } from "./localGroup";

/** The settings of a group that its members change. */
type GroupSettings = Pick<Group, "title" | "icon" | "description" | "currencyCode">;

/** What the user gives a category. */
type CategoryValues = Pick<Category, "name" | "icon">;

/**
 * What changes the settings and the categories of a group, through its outbox: each change shows at once, even offline.
 *
 * Each one resolves whether the change was written; a failure is reported as any other.
 */
interface SettingsWrites {
  /** Writes the settings that differ from the current ones. */
  save: (current: GroupSettings, next: GroupSettings) => Promise<boolean>;
  addCategory: (values: CategoryValues) => Promise<boolean>;
  editCategory: (categoryId: string, values: CategoryValues) => Promise<boolean>;
  removeCategory: (categoryId: string) => Promise<boolean>;
}

/**
 * The changes that turn the settings of a group into others, none when they are the same.
 *
 * The currency is a change of its own: the server refuses it for a group whose expenses were all deleted, which the
 * local copy does not know, and the other settings must not be refused with it.
 */
function settingsChanges(current: GroupSettings, next: GroupSettings): LocalChange[] {
  const details = {
    ...(next.title === current.title ? {} : { title: next.title }),
    ...(next.icon === current.icon ? {} : { icon: next.icon }),
    ...(next.description === current.description ? {} : { description: next.description }),
  };

  return [
    ...(Object.keys(details).length === 0 ? [] : [{ type: "group.update" as const, ...details }]),
    ...(next.currencyCode === current.currencyCode
      ? []
      : [{ type: "group.update" as const, currencyCode: next.currencyCode }]),
  ];
}

/**
 * Changes the settings and the categories of a group through its outbox.
 *
 * The server checks each change again, and its refusal shows among the notices of the synchronization.
 *
 * @param groupId - The group, whose copy is loaded.
 */
export function useSettingsWrites(groupId: MaybeRefOrGetter<string>): SettingsWrites {
  const { attempt } = useGroupWrites(groupId);

  /** Writes the changes in their order, stopping at the first one that could not be written. */
  async function attemptAll(changes: readonly LocalChange[]): Promise<boolean> {
    for (const change of changes) {
      if (!(await attempt(change))) {
        return false;
      }
    }

    return true;
  }

  return {
    async save(current: GroupSettings, next: GroupSettings): Promise<boolean> {
      return await attemptAll(settingsChanges(current, next));
    },
    async addCategory({ name, icon }: CategoryValues): Promise<boolean> {
      return await attempt({ type: "category.upsert", entityId: uuidv7(), name, icon });
    },
    async editCategory(categoryId: string, { name, icon }: CategoryValues): Promise<boolean> {
      return await attempt({ type: "category.upsert", entityId: categoryId, name, icon });
    },
    async removeCategory(categoryId: string): Promise<boolean> {
      return await attempt({ type: "category.delete", entityId: categoryId });
    },
  };
}
