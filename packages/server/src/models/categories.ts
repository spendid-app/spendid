import { z } from "@hono/zod-openapi";
import { CATEGORY_NAME_LENGTH, ICON_MAX_LENGTH, MAX_CATEGORY_POSITION } from "@spendid/shared";
import { clientIdSchema, iconSchema } from "./fields";

/** Place of a category in the list of its group, from 0 to {@link MAX_CATEGORY_POSITION}, which its column holds. */
export const positionSchema = z
  .int()
  .min(0, "The place must not be negative.")
  .max(MAX_CATEGORY_POSITION, `The place must be at most ${MAX_CATEGORY_POSITION}.`);

/** Name of a category that a client sends, trimmed. */
export const categoryNameSchema = z
  .string()
  .trim()
  .min(CATEGORY_NAME_LENGTH.min, `The name must have at least ${CATEGORY_NAME_LENGTH.min} character.`)
  .max(CATEGORY_NAME_LENGTH.max, `The name must have at most ${CATEGORY_NAME_LENGTH.max} characters.`);

/** Category of a group, as the clients read it. */
export const categorySchema = z
  .object({
    id: z.uuid(),
    name: z.string().min(CATEGORY_NAME_LENGTH.min).max(CATEGORY_NAME_LENGTH.max),
    icon: z.string().max(ICON_MAX_LENGTH),
    position: positionSchema,
    rev: z.int().min(1),
  })
  .openapi("Category");

/** Category of a group, as the clients read it. */
export type Category = z.infer<typeof categorySchema>;

/** Categories of a group, in the order of their positions. */
export const categoryListSchema = z.array(categorySchema);

/** Creation or change of a category, sent through the mutations of the group. */
export const categoryUpsertMutationSchema = z
  .object({
    type: z.literal("category.upsert"),
    mutationId: z.uuid(),
    /** Category to create or change, with the identifier the client generated. */
    entityId: clientIdSchema,
    /** `rev` of the category that the client edited, `null` or left out for a creation. */
    baseRev: z.int().min(1).nullable().optional(),
    name: categoryNameSchema,
    icon: iconSchema,
    /** Place in the list; left out, a creation goes last and a change keeps the current place. */
    position: positionSchema.optional(),
  })
  .openapi("CategoryUpsertMutation");

/** Creation or change of a category, sent through the mutations of the group. */
type CategoryUpsertMutation = z.infer<typeof categoryUpsertMutationSchema>;

/** What a `category.upsert` writes: the category, its name, its icon and its place. */
export type CategoryUpsert = Pick<CategoryUpsertMutation, "entityId" | "name" | "icon" | "position">;

/** Deletion of a category, which leaves its expenses without a category, sent through the mutations of the group. */
export const categoryDeleteMutationSchema = z
  .object({
    type: z.literal("category.delete"),
    mutationId: z.uuid(),
    entityId: clientIdSchema,
    baseRev: z.int().min(1),
  })
  .openapi("CategoryDeleteMutation");
