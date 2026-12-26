/**
 * Creates the development accounts on a server of this machine, through its sign-up route.
 *
 * Usage: `bun run db:seed <server URL> [number of accounts]`. The URL has no default, so that nobody writes to the
 * database of a server they did not mean.
 *
 * @module
 */

import { DEV_ACCOUNTS_NO_PROXY } from "./config";
import { devAccount, parseSeedArguments, seedAccount } from "./dev-accounts";

const MS_PER_SECOND = 1000;

async function announceWait(seconds: number): Promise<void> {
  process.stdout.write(`The server limits the sign-ups: waiting ${seconds} s.\n`);
  await Bun.sleep(seconds * MS_PER_SECOND);
}

async function main(): Promise<void> {
  const { server, count } = parseSeedArguments(process.argv.slice(2));

  // Bun would send the accounts to the proxy of HTTP_PROXY, even for localhost. It reads both spellings.
  process.env["NO_PROXY"] = DEV_ACCOUNTS_NO_PROXY;
  process.env["no_proxy"] = DEV_ACCOUNTS_NO_PROXY;

  for (let number = 1; number <= count; number += 1) {
    const account = devAccount(number);
    const outcome = await seedAccount(server, account, announceWait);

    process.stdout.write(`${account.name}   ${account.email}   ${account.password}   ${outcome}\n`);
  }
}

try {
  await main();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
