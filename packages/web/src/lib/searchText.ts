/**
 * Folds a text for a search: lower case, accents left out, so that "lea" finds "Léa".
 *
 * Both apostrophes are one, as a phone types the curly one where a keyboard types the straight one.
 */
export function foldText(text: string, locale: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replaceAll("’", "'")
    .toLocaleLowerCase(locale);
}
