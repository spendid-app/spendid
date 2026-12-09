import type { OpenAPIHono } from "@hono/zod-openapi";
import { createApp } from "./app";
import { authSettings } from "./auth/settings";
import type { OpenDatabase } from "./db/database";
import type { Database } from "./db/schema";
import type { Mailer } from "./mail/mailer";
import type { GroupLogListener } from "./models/group-log";
import { bothListeners, signalGroupChanges } from "./services/group-signals";
import { serverJobDefinitions } from "./services/job-definitions";
import { JobRunner } from "./services/job-runner";
import { ignoreLogAdvance } from "./services/log-entries";
import { MediaFiles } from "./storage/media-files";
import { ConcurrencyLimit } from "./utils/concurrency-limit";
import { OpenStreams } from "./utils/shutdown";
import type { Clock } from "./utils/time";
import { UserStreams } from "./utils/user-streams";
import { paymentMethodKeyRing, serverLimits } from "./utils/vars";
import type { Vars } from "./utils/vars";

/** What the server runs on, besides its settings: the database, and what a test replaces. */
export type ServerEnvironment = {
  /** Migrated database that the application and the jobs share. */
  readonly database: OpenDatabase<Database>;
  /** Sends the e-mails; none when `SMTP_URL` is not set. */
  readonly mailer?: Mailer | undefined;
  /** Clock of the application and of the jobs, `Date.now` by default; better-auth keeps the system clock. */
  readonly now?: Clock | undefined;
  /** Told after the commit of each write to a group log, by a request or by a job, besides the event streams. */
  readonly onGroupLogAdvanced?: GroupLogListener | undefined;
};

/** The parts of the server, assembled once, that `index.ts` serves and stops. */
export type ComposedServer = {
  readonly app: OpenAPIHono;
  /** Not started: the caller starts it once the application listens. */
  readonly jobs: JobRunner;
  /** Streams that the shutdown closes. */
  readonly streams: OpenStreams;
};

/**
 * Assembles the application and its jobs on the same files, clock, listener of the group logs, streams and keys.
 *
 * @param settings - Validated environment variables.
 * @param environment - Database, and what a test replaces: mailer, clock and listener.
 * @returns The application, the job runner and the open streams.
 */
export function composeServer(settings: Vars, environment: ServerEnvironment): ComposedServer {
  const { database, mailer, now } = environment;
  const streams = new OpenStreams();
  const userStreams = new UserStreams(settings.EVENT_STREAMS_PER_ACCOUNT);
  const files = new MediaFiles(settings.STORAGE_DIR);
  const onGroupLogAdvanced = environment.onGroupLogAdvanced ?? ignoreLogAdvance;
  const app = createApp({
    minClientVersion: settings.MIN_CLIENT_VERSION,
    limits: serverLimits(settings),
    accounts: {
      ...authSettings(settings, mailer),
      database,
      storageDir: settings.STORAGE_DIR,
      files,
      imageEncodes: new ConcurrencyLimit(settings.IMAGE_ENCODES),
      paymentMethodKeys: paymentMethodKeyRing(settings),
      now,
    },
    onGroupLogAdvanced,
    events: {
      openStreams: streams,
      userStreams,
    },
  });
  const jobs = new JobRunner({
    database,
    definitions: serverJobDefinitions({
      db: database.db,
      files,
      now: now ?? Date.now,
      onGroupLogAdvanced: bothListeners(signalGroupChanges(database.db, userStreams), onGroupLogAdvanced),
    }),
    now,
  });

  return {
    app,
    jobs,
    streams,
  };
}
