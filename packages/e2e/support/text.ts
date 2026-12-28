import { createI18n } from "vue-i18n";
import { compileIcuMessage } from "../../web/src/lib/icuMessage";
import enUS from "../../web/src/locales/en-US.json" with { type: "json" };
import { LOCALE } from "./config";

/** Keys of a tree of messages, joined by dots. */
type MessageKeyOf<Tree> = {
  [Key in keyof Tree & string]: Tree[Key] extends string ? Key : `${Key}.${MessageKeyOf<Tree[Key]>}`;
}[keyof Tree & string];

/** Key of a message of the web client. */
export type MessageKey = MessageKeyOf<typeof enUS>;

const i18n = createI18n({
  legacy: false,
  locale: LOCALE,
  messages: { "en-US": enUS },
  messageCompiler: compileIcuMessage,
});

/**
 * Reads a text of the web client in its source language, so that no journey repeats it.
 *
 * @param key - Key of the message; one that does not exist fails the type check.
 * @param named - Values of its parameters.
 */
export function text(key: MessageKey, named: Record<string, unknown> = {}): string {
  return i18n.global.t(key, named);
}

/** Reads a text that depends on a count, given to the message as `count`. */
export function countText(key: MessageKey, count: number): string {
  return i18n.global.t(key, count);
}
