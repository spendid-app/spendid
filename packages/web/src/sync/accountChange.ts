/**
 * The session of the browser belongs to another account than the one the page shows.
 *
 * Another tab signed in with it: what the page was asked to do for its account is given up. No message tells it: the
 * page follows the new account.
 */
export class AccountChangedError extends Error {
  constructor() {
    super("The session belongs to another account than the one the page shows.");
    this.name = "AccountChangedError";
  }
}
