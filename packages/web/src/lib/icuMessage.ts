import { IntlMessageFormat } from "intl-messageformat";
import type { MessageCompiler, MessageContext } from "vue-i18n";

/** Values that fill the arguments of a message: texts, numbers, or the Vue nodes of `<i18n-t>`. */
type MessageArguments = Record<string, string | number>;

/** What vue-i18n gives a message function, which its types leave out. */
type RuntimeContext = MessageContext & {
  readonly values: MessageArguments;
  /** Joins the parts of a text, and keeps those of a component translation as Vue nodes. */
  readonly normalize: (parts: readonly unknown[]) => string;
};

function isRuntimeContext(context: MessageContext): context is RuntimeContext {
  return "values" in context && "normalize" in context;
}

/** Formats already parsed, by locale then message: a list shows the same texts on every render. */
const formats = new Map<string, IntlMessageFormat>();

function formatOf(message: string, locale: string): IntlMessageFormat {
  const key = `${locale} ${message}`;
  let format = formats.get(key);

  if (format === undefined) {
    format = new IntlMessageFormat(message, locale, undefined, { ignoreTag: true });
    formats.set(key, format);
  }

  return format;
}

/**
 * Reads the messages of vue-i18n as ICU MessageFormat, in place of its own syntax.
 *
 * The plural categories are those of the locale the message comes from, so an English text shown for lack of a
 * translation keeps the English ones. A count given to `t` fills the `count` argument.
 */
export const compileIcuMessage: MessageCompiler = (message, { locale, key }) => {
  if (typeof message !== "string") {
    throw new TypeError(`The message ${key} is not a text, although no build step compiles the messages.`);
  }

  const format = formatOf(message, locale);

  return function formatMessage(context: MessageContext): string {
    if (!isRuntimeContext(context)) {
      throw new TypeError(`vue-i18n gave no values for the message ${key}.`);
    }

    return context.normalize(format.formatToParts(context.values).map(({ value }) => value));
  };
};
