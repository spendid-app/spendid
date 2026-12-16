/** One emoji, as Unicode recommends it for interchange: a flag, a keycap or a sequence count as one. */
const SINGLE_EMOJI = /^\p{RGI_Emoji}$/v;

/** Whether a text is exactly one emoji, among those that this browser knows. */
export function isSingleEmoji(text: string): boolean {
  return SINGLE_EMOJI.test(text);
}
