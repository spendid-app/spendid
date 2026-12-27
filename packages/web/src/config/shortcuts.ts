/** Where a shortcut works, which the table of the shortcuts tells apart, in its order. */
export const SHORTCUT_PLACES = ["everywhere", "group", "expense"] as const;

/** A place of the application where a shortcut works. */
type ShortcutPlace = (typeof SHORTCUT_PLACES)[number];

/** A shortcut of the keyboard: what is pressed, where, and what it does. */
interface Shortcut {
  /** The character that the key types, in lower case, or the name that the browser gives to a key without one. */
  key: string;
  /** Message key of the text to draw for a key whose name does not suit, in every language. */
  keyLabelKey?: string;
  place: ShortcutPlace;
  /** Message key of what it does, for the table of the shortcuts. */
  labelKey: string;
  /** Sends the form that holds the focus, with Ctrl, or Command on a Mac: it works while the user types. */
  inForms?: true;
  /** Runs again and again while the key is held down. */
  repeats?: true;
}

/**
 * Every shortcut of the application.
 *
 * What handles the keys, the tooltips, the menus, the fields and the table of the settings all read this list. A key
 * is used once, whatever the place. A key alone must not be one of a browser: `/` is the exception, which Firefox gives
 * to its quick search.
 */
export const SHORTCUTS = {
  search: { key: "/", place: "everywhere", labelKey: "shortcuts.actions.search" },
  filters: { key: "f", place: "everywhere", labelKey: "shortcuts.actions.filters" },
  overview: { key: "0", place: "everywhere", labelKey: "nav.overview" },
  createGroup: { key: "c", place: "everywhere", labelKey: "home.create" },
  joinGroup: { key: "j", place: "everywhere", labelKey: "home.join" },
  sidebar: { key: "b", place: "everywhere", labelKey: "shortcuts.actions.sidebar" },
  accountSettings: { key: ",", place: "everywhere", labelKey: "nav.accountSettings" },
  showShortcuts: { key: "?", place: "everywhere", labelKey: "shortcuts.actions.show" },
  submitForm: { key: "Enter", place: "everywhere", labelKey: "shortcuts.actions.submitForm", inForms: true },
  addExpense: { key: "n", place: "group", labelKey: "group.addExpense" },
  addReimbursement: { key: "r", place: "group", labelKey: "group.addReimbursement" },
  invite: { key: "i", place: "group", labelKey: "group.invite" },
  expenses: { key: "1", place: "group", labelKey: "group.sectionNames.expenses" },
  balance: { key: "2", place: "group", labelKey: "group.sectionNames.balance" },
  stats: { key: "3", place: "group", labelKey: "group.sectionNames.stats" },
  activity: { key: "4", place: "group", labelKey: "group.sectionNames.activity" },
  participants: { key: "5", place: "group", labelKey: "group.sectionNames.participants" },
  settings: { key: "6", place: "group", labelKey: "shortcuts.actions.groupSettings" },
  panel: { key: "p", place: "group", labelKey: "shortcuts.actions.panel" },
  nextExpense: { key: "ArrowDown", place: "expense", labelKey: "shortcuts.actions.nextExpense", repeats: true },
  previousExpense: { key: "ArrowUp", place: "expense", labelKey: "shortcuts.actions.previousExpense", repeats: true },
  editExpense: { key: "e", place: "expense", labelKey: "expense.edit" },
  duplicateExpense: { key: "d", place: "expense", labelKey: "expense.duplicate" },
  deleteExpense: {
    key: "Delete",
    keyLabelKey: "shortcuts.keys.delete",
    place: "expense",
    labelKey: "expense.delete",
  },
} as const satisfies Record<string, Shortcut>;

/** Name of a shortcut in {@link SHORTCUTS}. */
export type ShortcutName = keyof typeof SHORTCUTS;

function isShortcutName(name: string): name is ShortcutName {
  return Object.hasOwn(SHORTCUTS, name);
}

/** The names of all the shortcuts, in the order of the list. */
export const SHORTCUT_NAMES: readonly ShortcutName[] = Object.keys(SHORTCUTS).filter(isShortcutName);

/** A shortcut of the list, whichever it is. */
export function shortcutOf(name: ShortcutName): Shortcut {
  return SHORTCUTS[name];
}

/** Key of the browser storage that keeps whether the shortcuts work on this device. */
export const SHORTCUTS_STORAGE_KEY = "spendid-shortcuts";
