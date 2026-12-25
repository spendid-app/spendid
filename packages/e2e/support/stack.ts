import { z } from "zod";

/** Environment variable through which the global setup tells the workers where its servers listen. */
const STACK_VARIABLE = "SPENDID_E2E_STACK";

const runningServerSchema = z.object({
  /** Origin of the server, which also serves the web client. */
  url: z.string(),
  /** Database of the server, for what only the passing of time would change. */
  databaseUrl: z.string(),
  /** Key that signs what the server sends, for a link that only the passing of time would make expire. */
  secretKey: z.string(),
});

const stackSchema = z.object({
  servers: z.object({
    /** Registration is open and no e-mail is sent. */
    open: runningServerSchema,
    /** Registration needs a code or an invitation link, and the server sends e-mails. */
    invite: runningServerSchema,
    /** Registration is closed. */
    closed: runningServerSchema,
    /** Registration is open and the groups have low limits. */
    limited: runningServerSchema,
    /** Registration is open, over plain HTTP at the address of a private network. */
    network: runningServerSchema,
    /** Registration is open, and the server is set up for HTTPS while its pages open over plain HTTP. */
    secured: runningServerSchema,
  }),
  /** Folder that holds one file per e-mail received. */
  mailFolder: z.string(),
});

/** Where a server listens and stores its data. */
export type RunningServer = z.infer<typeof runningServerSchema>;

/** What the global setup started for the run. */
export type Stack = z.infer<typeof stackSchema>;

/** Servers of the run, each with settings of its own. */
export type ServerName = keyof Stack["servers"];

/** Shares the servers with the workers, which inherit the environment of the global setup. */
export function publishStack(stack: Stack): void {
  process.env[STACK_VARIABLE] = JSON.stringify(stack);
}

/**
 * Reads the servers that the global setup started.
 *
 * @throws {Error} The global setup did not run.
 */
export function readStack(): Stack {
  const published = process.env[STACK_VARIABLE];

  if (published === undefined) {
    throw new Error("The servers are not started: run the journeys through the Playwright configuration.");
  }

  return stackSchema.parse(JSON.parse(published));
}
