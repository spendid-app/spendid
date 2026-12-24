import { Client } from "pg";
import { readStack } from "./stack";
import type { ServerName } from "./stack";

/**
 * Runs one statement on a connection of its own.
 *
 * @param url - Address of the database.
 * @param statement - Statement to run.
 * @param values - Values of its parameters.
 * @returns How many rows it touched.
 */
export async function runStatement(url: string, statement: string, values: readonly string[] = []): Promise<number> {
  const client = new Client({ connectionString: url });

  await client.connect();

  try {
    const { rowCount } = await client.query(statement, [...values]);

    return rowCount ?? 0;
  } finally {
    await client.end();
  }
}

/**
 * Makes every session of an account expire at once, as weeks without a visit would.
 *
 * @param serverName - Server of the account.
 * @param email - Address of the account.
 */
export async function expireSessions(serverName: ServerName, email: string): Promise<void> {
  const expired = await runStatement(
    readStack().servers[serverName].databaseUrl,
    `update session set expires_at = now() - interval '1 minute'
     where user_id = (select id from users where email = $1)`,
    [email],
  );

  if (expired === 0) {
    throw new Error("The account has no session to expire.");
  }
}
