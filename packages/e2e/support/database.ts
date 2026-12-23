import { Client } from "pg";
import { readStack } from "./stack";
import type { ServerName } from "./stack";

/**
 * Makes every session of an account expire at once, as weeks without a visit would.
 *
 * @param serverName - Server of the account.
 * @param email - Address of the account.
 */
export async function expireSessions(serverName: ServerName, email: string): Promise<void> {
  const client = new Client({ connectionString: readStack().servers[serverName].databaseUrl });

  await client.connect();

  try {
    const { rowCount } = await client.query(
      `update session set expires_at = now() - interval '1 minute'
       where user_id = (select id from users where email = $1)`,
      [email],
    );

    if (rowCount === 0) {
      throw new Error("The account has no session to expire.");
    }
  } finally {
    await client.end();
  }
}
