import { CATEGORY_NAME_LENGTH, ICON_MAX_LENGTH } from "@spendid/shared";
import { z } from "zod";
import type { Translate } from "../auth/schemas";
import { isSingleEmoji } from "../emoji/singleEmoji";

/** Message keys of the errors that the forms of the settings show before they write anything. */
const ERROR_KEYS = {
  nameRequired: "settings.errors.nameRequired",
  nameTooLong: "settings.errors.nameTooLong",
  nameTaken: "settings.errors.nameTaken",
  icon: "settings.errors.icon",
  member: "settings.errors.member",
  otherTitle: "settings.errors.otherTitle",
} as const;

type CategorySchema = z.ZodObject<{ name: z.ZodString; icon: z.ZodString }>;

/**
 * The form of a category, new or not: its name and its icon, both mandatory.
 *
 * @param t - The translator.
 * @param isTaken - Whether another category of the group already has a name.
 */
export function categorySchema(t: Translate, isTaken: (name: string) => boolean): CategorySchema {
  return z.object({
    name: z
      .string()
      .trim()
      .min(CATEGORY_NAME_LENGTH.min, { error: () => t(ERROR_KEYS.nameRequired) })
      .max(CATEGORY_NAME_LENGTH.max, { error: () => t(ERROR_KEYS.nameTooLong, { max: CATEGORY_NAME_LENGTH.max }) })
      .refine((name) => !isTaken(name), { error: (issue) => t(ERROR_KEYS.nameTaken, { name: String(issue.input) }) }),
    icon: z
      .string()
      .max(ICON_MAX_LENGTH, { error: () => t(ERROR_KEYS.icon) })
      .refine(isSingleEmoji, { error: () => t(ERROR_KEYS.icon) }),
  });
}

/** Values of the form of a category, as the user types them and as its schema parses them. */
export type CategoryForm = z.input<CategorySchema>;
export type CategoryValues = z.output<CategorySchema>;

type TransferSchema = z.ZodObject<{ userId: z.ZodString }>;

/** The form that names the member who becomes the owner of the group. */
export function transferSchema(t: Translate): TransferSchema {
  return z.object({ userId: z.string({ error: () => t(ERROR_KEYS.member) }) });
}

export type TransferValues = z.output<TransferSchema>;

type DeletionSchema = z.ZodObject<{ title: z.ZodString }>;

/** The form that confirms the deletion of a group, by typing its title. */
export function deletionSchema(t: Translate, groupTitle: string): DeletionSchema {
  return z.object({
    title: z
      .string()
      .trim()
      .refine((title) => title === groupTitle, { error: () => t(ERROR_KEYS.otherTitle) }),
  });
}

export type DeletionForm = z.input<DeletionSchema>;
