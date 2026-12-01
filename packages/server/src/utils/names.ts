/**
 * Builds the key that makes a participant or category name unique within its group, case-insensitive.
 *
 * Two names that differ only by case or by the Unicode form of their characters get the same key.
 *
 * @param name - Name as stored, already trimmed.
 * @returns The key of the `name_key` column.
 */
export function nameKey(name: string): string {
  return name.normalize("NFKC").toLowerCase();
}
