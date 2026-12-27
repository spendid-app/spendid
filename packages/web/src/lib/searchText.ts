/** Folds a text for a search: lower case, accents left out, so that "lea" finds "Léa". */
export function foldText(text: string, locale: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase(locale);
}
