import type { MutationResult } from "@spendid/client";
import type { LocalDatabase } from "./database";
import { entityKeyOf, targetOf, type MutationTarget, type QueuedMutation } from "./mutations";
import type { NamedEntity } from "./notices";

/** Name or title of an entity in the version the server answered with, `null` when it holds none. */
export function nameInVersion(version: MutationResult["current"]): string | null {
  if (version === null) {
    return null;
  }

  return "title" in version ? version.title : version.name;
}

/** Name or title of an entity in the local copy, `null` when the copy does not hold it. */
export async function nameInCopy(
  database: LocalDatabase,
  groupId: string,
  target: MutationTarget,
): Promise<string | null> {
  const key: [string, string] = [groupId, target.entityId];

  if (target.entity === "group") {
    return (await database.groups.get(groupId))?.group.title ?? null;
  }

  if (target.entity === "participant") {
    return (await database.participants.get(key))?.entity.name ?? null;
  }

  if (target.entity === "category") {
    return (await database.categories.get(key))?.entity.name ?? null;
  }

  return (await database.expenses.get(key))?.entity.title ?? null;
}

/** Name or title that a mutation gives its entity, `null` for a deletion. */
export function nameInMutation(mutation: QueuedMutation): string | null {
  if (mutation.type === "group.update") {
    return mutation.title ?? null;
  }

  if (mutation.type === "participant.upsert" || mutation.type === "category.upsert") {
    return mutation.name;
  }

  return mutation.type === "expense.upsert" ? mutation.expense.title : null;
}

/**
 * Names the entities that mutations write, each once, in the order they first appear.
 *
 * An entity is named as the last mutation that names it does, and as the local copy does when none names it.
 *
 * @param database - The local database, which still holds the copy of the group.
 * @param groupId - The group of the mutations.
 * @param mutations - The mutations, in the order of the outbox.
 */
export async function entitiesOf(
  database: LocalDatabase,
  groupId: string,
  mutations: readonly QueuedMutation[],
): Promise<NamedEntity[]> {
  const byKey = new Map<string, QueuedMutation[]>();

  for (const mutation of mutations) {
    const key = entityKeyOf(mutation, groupId);
    byKey.set(key, [...(byKey.get(key) ?? []), mutation]);
  }

  return await Promise.all(
    [...byKey.values()].map(async (writes): Promise<NamedEntity> => {
      const [first] = writes;

      if (first === undefined) {
        throw new Error("An entity was listed without a mutation that writes it.");
      }

      const target = targetOf(first, groupId);
      const given = writes.map(nameInMutation).findLast((name) => name !== null);

      return { entity: target.entity, name: given ?? (await nameInCopy(database, groupId, target)) };
    }),
  );
}
