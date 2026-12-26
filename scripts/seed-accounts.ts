/**
 * Creates the development accounts on a server of this machine, through its sign-up route.
 *
 * Usage: `bun run db:seed <server URL> [number of accounts]`. The URL has no default, so that nobody writes to the
 * database of a server they did not mean.
 *
 * @module
 */

import { devAccount, parseSeedArguments, seedAccount } from "./dev-accounts";

async function main(): Promise<void> {
  const { server, count } = parseSeedArguments(process.argv.slice(2));

  for (let number = 1; number <= count; number += 1) {
    const account = devAccount(number);
    const outcome = await seedAccount(server, account);

    process.stdout.write(`${account.name}   ${account.email}   ${account.password}   ${outcome}\n`);
  }
}

try {
  await main();
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
