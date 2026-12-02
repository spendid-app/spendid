import { sql } from "kysely";
import type { Kysely } from "kysely";
import type { DatabaseKind } from "../../src/db/database";
import type { Database } from "../../src/db/schema";

/** Name of the trigger with which a test makes the database refuse to store one result. */
const FAILING_TRIGGER = "refuse_stored_result";

/**
 * Makes the database refuse to store the result of one mutation, after the mutation took its log number.
 *
 * The whole batch then fails and rolls back.
 *
 * @param db - Migrated test database.
 * @param kind - Engine of the database.
 * @param mutationId - Mutation whose result is refused.
 */
export async function refuseToStore(db: Kysely<Database>, kind: DatabaseKind, mutationId: string): Promise<void> {
  const id = sql.lit(mutationId);

  if (kind === "postgres") {
    await sql`create function ${sql.id(FAILING_TRIGGER)}() returns trigger language plpgsql as $$
      begin raise exception 'The test refuses to store this result.'; end $$`.execute(db);
    await sql`create trigger ${sql.id(FAILING_TRIGGER)} before insert on applied_mutations for each row
      when (new.mutation_id = ${id}) execute function ${sql.id(FAILING_TRIGGER)}()`.execute(db);

    return;
  }

  await sql`create trigger ${sql.id(FAILING_TRIGGER)} before insert on applied_mutations
    when new.mutation_id = ${id} begin select raise(abort, 'The test refuses to store this result.'); end`.execute(db);
}

/**
 * Removes the trigger of {@link refuseToStore}, if any.
 *
 * @param db - Migrated test database.
 * @param kind - Engine of the database.
 */
export async function storeAgain(db: Kysely<Database>, kind: DatabaseKind): Promise<void> {
  if (kind === "postgres") {
    await sql`drop trigger if exists ${sql.id(FAILING_TRIGGER)} on applied_mutations`.execute(db);
    await sql`drop function if exists ${sql.id(FAILING_TRIGGER)}()`.execute(db);

    return;
  }

  await sql`drop trigger if exists ${sql.id(FAILING_TRIGGER)}`.execute(db);
}

/** Name of the trigger with which a test makes the database refuse to delete photos. */
const KEPT_PHOTOS_TRIGGER = "refuse_deleted_photo";

/**
 * Makes the database refuse to delete any photo, a deletion through the cascade of its group included.
 *
 * The whole transaction that deletes one then fails and rolls back.
 *
 * @param db - Migrated test database.
 * @param kind - Engine of the database.
 * @param groupId - Only the photos of this group are kept; every photo when undefined.
 */
export async function refuseToDeletePhotos(db: Kysely<Database>, kind: DatabaseKind, groupId?: string): Promise<void> {
  const refused = groupId === undefined ? sql`` : sql`when (old.group_id = ${sql.lit(groupId)})`;

  if (kind === "postgres") {
    await sql`create function ${sql.id(KEPT_PHOTOS_TRIGGER)}() returns trigger language plpgsql as $$
      begin raise exception 'The test refuses to delete this photo.'; end $$`.execute(db);
    await sql`create trigger ${sql.id(KEPT_PHOTOS_TRIGGER)} before delete on media
      for each row ${refused} execute function ${sql.id(KEPT_PHOTOS_TRIGGER)}()`.execute(db);

    return;
  }

  await sql`create trigger ${sql.id(KEPT_PHOTOS_TRIGGER)} before delete on media ${refused}
    begin select raise(abort, 'The test refuses to delete this photo.'); end`.execute(db);
}

/**
 * Removes the trigger of {@link refuseToDeletePhotos}, if any.
 *
 * @param db - Migrated test database.
 * @param kind - Engine of the database.
 */
export async function deletePhotosAgain(db: Kysely<Database>, kind: DatabaseKind): Promise<void> {
  if (kind === "postgres") {
    await sql`drop trigger if exists ${sql.id(KEPT_PHOTOS_TRIGGER)} on media`.execute(db);
    await sql`drop function if exists ${sql.id(KEPT_PHOTOS_TRIGGER)}()`.execute(db);

    return;
  }

  await sql`drop trigger if exists ${sql.id(KEPT_PHOTOS_TRIGGER)}`.execute(db);
}
