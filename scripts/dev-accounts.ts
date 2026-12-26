import {
  ACCOUNT_EXISTS_CODE,
  DEV_ACCOUNTS_DEFAULT_COUNT,
  DEV_ACCOUNTS_HOSTS,
  SIGN_UP_ROUTE,
  SIGN_UP_TIMEOUT_MS,
} from "./config";
import { isJsonObject } from "./json";

const HTTP_UNPROCESSABLE = 422;
const HTTP_TOO_MANY_REQUESTS = 429;
const MS_PER_SECOND = 1000;

/** Name and credentials of a development account, as the sign-up takes them. */
export type DevAccount = {
  readonly name: string;
  readonly email: string;
  readonly password: string;
};

/** What the command asks for. */
export type SeedRequest = {
  readonly server: URL;
  readonly count: number;
};

/** What a sign-up did. */
export type SeedOutcome = "created" | "already there";

/** Waits before a sign-up is sent again. */
export type Wait = (milliseconds: number) => Promise<void>;

/**
 * Builds a development account from its number.
 *
 * @param number - Number of the account, from 1.
 * @returns The account.
 */
export function devAccount(number: number): DevAccount {
  return { name: `Dev ${number}`, email: `dev-${number}@example.com`, password: `spendid-dev-${number}` };
}

function parseServer(address: string | undefined): URL {
  if (address === undefined || !URL.canParse(address)) {
    throw new Error("Give the URL of the server, such as http://localhost:3000.");
  }

  const server = new URL(address);

  if (!DEV_ACCOUNTS_HOSTS.includes(server.hostname)) {
    throw new Error("The accounts are for local development only: the server must be on this machine.");
  }

  return server;
}

/**
 * Reads the arguments of the command: the URL of the server, then the number of accounts.
 *
 * @param args - Arguments of the command.
 * @returns The server and the number of accounts.
 * @throws {Error} The URL is missing or not on this machine, or the number is not a positive integer.
 */
export function parseSeedArguments(args: readonly string[]): SeedRequest {
  const [address, count] = args;
  const server = parseServer(address);

  if (count !== undefined && !/^[1-9]\d*$/.test(count)) {
    throw new Error("The number of accounts must be a positive integer.");
  }

  return { server, count: count === undefined ? DEV_ACCOUNTS_DEFAULT_COUNT : Number(count) };
}

async function sendSignUp(server: URL, account: DevAccount): Promise<Response> {
  return await fetch(new URL(SIGN_UP_ROUTE, server), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(account),
    // A redirection could lead the accounts to another machine.
    redirect: "error",
    signal: AbortSignal.timeout(SIGN_UP_TIMEOUT_MS),
  });
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * Signs a development account up, waiting as long as the server asks when it limits the sign-ups.
 *
 * @param server - URL of the server, on this machine.
 * @param account - Account to create.
 * @param wait - Waits before the sign-up is sent again.
 * @returns What the sign-up did.
 * @throws {Error} The server refused the account, or sends e-mails and waits for its address to be confirmed.
 */
export async function seedAccount(server: URL, account: DevAccount, wait: Wait = Bun.sleep): Promise<SeedOutcome> {
  const response = await sendSignUp(server, account);
  const text = await response.text();
  const body = parseJson(text);
  const retryAfterSeconds = Number(response.headers.get("retry-after"));

  if (response.status === HTTP_TOO_MANY_REQUESTS && retryAfterSeconds > 0) {
    await wait(retryAfterSeconds * MS_PER_SECOND);

    return await seedAccount(server, account, wait);
  }

  if (response.status === HTTP_UNPROCESSABLE && isJsonObject(body) && body["code"] === ACCOUNT_EXISTS_CODE) {
    return "already there";
  }

  if (response.ok && isJsonObject(body) && body["token"] === null) {
    throw new Error("This server sends e-mails: use one without SMTP.");
  }

  if (!response.ok || !isJsonObject(body) || typeof body["token"] !== "string") {
    throw new Error(`The sign-up of ${account.email} answered ${response.status}: ${text}`);
  }

  return "created";
}
