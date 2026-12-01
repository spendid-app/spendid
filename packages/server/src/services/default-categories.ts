import type { NewCategory } from "../repositories/category-writes";
import { translate } from "../utils/i18n";

/** Categories copied into every new group, in their order, each with the key of its name and its emoji. */
const DEFAULT_CATEGORIES = [
  {
    key: "groceries",
    icon: "🛒",
  },
  {
    key: "restaurant",
    icon: "🍽️",
  },
  {
    key: "housing",
    icon: "🏠",
  },
  {
    key: "transport",
    icon: "🚗",
  },
  {
    key: "travel",
    icon: "✈️",
  },
  {
    key: "leisure",
    icon: "🎉",
  },
  {
    key: "health",
    icon: "💊",
  },
  {
    key: "gifts",
    icon: "🎁",
  },
  {
    key: "bills",
    icon: "🧾",
  },
  {
    key: "other",
    icon: "📦",
  },
] as const;

/**
 * Builds the default categories of a new group, named in the language of its creator.
 *
 * @param locale - Language of the creator; a language without translations gets the English names.
 * @returns The categories, with new identifiers and their positions.
 */
export function defaultCategories(locale: string): NewCategory[] {
  return DEFAULT_CATEGORIES.map((category, position) => ({
    id: Bun.randomUUIDv7(),
    name: translate(locale, `categories.${category.key}`),
    icon: category.icon,
    position,
  }));
}
