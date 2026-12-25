import { ACCOUNT_HEADER } from "../config/api";

/** Gives the account that the page shows, `undefined` until it shows one. */
type AccountReader = () => string | undefined;

let readShownAccount: AccountReader = () => undefined;

/** Tells the requests where to read the account that the page shows, at the time each one is sent. */
export function readShownAccountWith(reader: AccountReader): void {
  readShownAccount = reader;
}

/** The account that the page shows now, `undefined` until it shows one. */
export function shownAccountId(): string | undefined {
  return readShownAccount();
}

/**
 * Header that names the account a request is meant for: the server refuses it when the session belongs to another one.
 *
 * An action of several requests reads the account once, when the user acts, and names it in each: the page may be given
 * to another account in between.
 *
 * @param accountId - The account, `undefined` when the page showed none yet: the action then names none itself.
 */
export function accountHeaders(accountId: string | undefined): Record<string, string> {
  return accountId === undefined ? {} : { [ACCOUNT_HEADER]: accountId };
}
