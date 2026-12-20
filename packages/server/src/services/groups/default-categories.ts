import type { NewCategory } from "../../repositories/category-writes";
import { translate } from "../../utils/i18n";

const DEFAULT_CATEGORIES = [
  { key: "groceries", icon: "🛒" },
  { key: "restaurant", icon: "🍽️" },
  { key: "housing", icon: "🏠" },
  { key: "transport", icon: "🚗" },
  { key: "travel", icon: "✈️" },
  { key: "leisure", icon: "🎉" },
  { key: "health", icon: "💊" },
  { key: "gifts", icon: "🎁" },
  { key: "bills", icon: "🧾" },
  { key: "other", icon: "📦" },
] as const;

export function defaultCategories(locale: string): NewCategory[] {
  return DEFAULT_CATEGORIES.map((category, position) => ({
    id: Bun.randomUUIDv7(),
    name: translate(locale, `categories.${category.key}`),
    icon: category.icon,
    position,
  }));
}
