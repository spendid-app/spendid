/** The shape of one emoji, which also lets through some sequences that Unicode does not recommend. */
const EMOJI_SHAPE =
  /^(?:\p{Regional_Indicator}{2}|[#*0-9]️⃣|\u{1F3F4}[\u{E0020}-\u{E007E}]+\u{E007F}|(?:\p{Emoji_Modifier_Base}\p{Emoji_Modifier}|\p{Emoji_Presentation}|\p{Extended_Pictographic}️)(?:‍(?:\p{Emoji_Modifier_Base}\p{Emoji_Modifier}|\p{Emoji_Presentation}|\p{Extended_Pictographic}️))*)$/u;

/**
 * Builds the pattern of one emoji, as Unicode recommends it for interchange, or its shape in an older browser.
 *
 * The `v` flag is missing from browsers that the build still targets. A regex literal with it would be a syntax error
 * there, which would keep the whole application from loading.
 */
function singleEmojiPattern(): RegExp {
  try {
    return new RegExp(String.raw`^\p{RGI_Emoji}$`, "v");
  } catch {
    return EMOJI_SHAPE;
  }
}

const SINGLE_EMOJI = singleEmojiPattern();

/** Whether a text is exactly one emoji: a flag, a keycap or a sequence count as one. */
export function isSingleEmoji(text: string): boolean {
  return SINGLE_EMOJI.test(text);
}
