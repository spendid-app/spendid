import { join } from "node:path";
import { GROUP_CHANGED_EVENT, HEARTBEAT_COMMENT, READY_EVENT, SSE_HEARTBEAT_MS } from "../../src/services/events/sse";
import {
  COMPOSE_FILE,
  EVENTS_PATH,
  HEALTH_PATH,
  HOLD_MS,
  PRIVATE_PATHS,
  PRIVATE_PATH_STATUS,
  PROXIES,
  PUBLIC_HOST,
  type ProxyTarget,
  READY_DEADLINE_MS,
  SERVER_PORT,
  SERVER_SECURITY_HEADERS,
  SIGNAL_DEADLINE_MS,
  SIGNAL_PATH,
} from "./config";
import { serveEvents } from "./server";
import { type StreamEntry, Subscriber } from "./subscriber";

/** Root of the repository, where the Compose file paths start. */
const REPO_ROOT = join(import.meta.dir, "..", "..", "..", "..");

/** Headers of every request: the proxies route on the domain of their configuration. */
const HEADERS: Record<string, string> = { Host: PUBLIC_HOST };

/** Delay between two attempts to reach a proxy that is still starting. */
const PROXY_POLL_INTERVAL_MS = 500;

const MS_PER_SECOND = 1000;

/** Text of a heartbeat entry: the comment line without its colon and line breaks. */
const HEARTBEAT_TEXT = HEARTBEAT_COMMENT.slice(1).trim();

/** A proxy under test with the subscriber that listens through it. */
type Lane = {
  proxy: ProxyTarget;
  baseUrl: string;
  subscriber: Subscriber;
};

/**
 * Writes one line of the report.
 *
 * @param line - Full sentence.
 */
function report(line: string): void {
  process.stdout.write(`${line}\n`);
}

/**
 * Runs `docker compose` on the smoke test file and fails when it fails.
 *
 * @param args - Arguments after the file.
 */
async function compose(...args: string[]): Promise<void> {
  const child = Bun.spawn(["docker", "compose", "--file", COMPOSE_FILE, ...args], {
    cwd: REPO_ROOT,
    stdout: "inherit",
    stderr: "inherit",
  });

  if ((await child.exited) !== 0) {
    throw new Error(`docker compose ${args.join(" ")} failed.`);
  }
}

/**
 * Waits until a proxy forwards the liveness route to the server.
 *
 * @param deadline - Time after which the wait fails, in milliseconds since the epoch.
 */
async function waitForProxy(lane: Lane, deadline: number = Date.now() + READY_DEADLINE_MS): Promise<void> {
  try {
    const response = await fetch(`${lane.baseUrl}${HEALTH_PATH}`, { headers: HEADERS });

    if (response.ok) {
      return;
    }
  } catch {
    // The proxy is not listening yet.
  }

  if (Date.now() >= deadline) {
    throw new Error(`${lane.proxy.service} did not forward ${HEALTH_PATH} within ${READY_DEADLINE_MS} ms.`);
  }

  await Bun.sleep(PROXY_POLL_INTERVAL_MS);

  return waitForProxy(lane, deadline);
}

/**
 * Tells whether an entry is the `ready` event.
 */
function isReady(entry: StreamEntry): boolean {
  return entry.kind === "event" && entry.event === READY_EVENT;
}

/**
 * Tells whether an entry is a cut of the stream.
 */
function isClosed(entry: StreamEntry): boolean {
  return entry.kind === "closed";
}

/**
 * Tells whether an entry is a heartbeat comment.
 */
function isHeartbeat(entry: StreamEntry): boolean {
  return entry.kind === "comment" && entry.text === HEARTBEAT_TEXT;
}

/**
 * Emits a signal through the proxy and checks that it comes back on the stream in time.
 *
 * @param groupId - Group named in the signal, unique per check.
 * @returns The delay between the emission and the reception, in milliseconds.
 */
async function checkSignal(lane: Lane, groupId: string): Promise<number> {
  const from = lane.subscriber.entries.length;
  const received = lane.subscriber.waitFor(
    (entry) => entry.kind === "event" && entry.event === GROUP_CHANGED_EVENT && entry.data.includes(groupId),
    from,
    SIGNAL_DEADLINE_MS,
  );
  const sentAt = Date.now();
  const url = `${lane.baseUrl}${SIGNAL_PATH}?user=${lane.proxy.service}&group=${groupId}`;
  const response = await fetch(url, { method: "POST", headers: HEADERS });

  if (!response.ok) {
    throw new Error(`${lane.proxy.service} answered ${response.status} to the signal.`);
  }

  const entry = await received;

  return entry.at - sentAt;
}

/**
 * Keeps a stream silent apart from its heartbeats, longer than the default proxy timeouts, and checks it stays open.
 */
async function checkHold(lane: Lane): Promise<void> {
  const from = lane.subscriber.entries.length;

  await Bun.sleep(HOLD_MS);

  const seen = lane.subscriber.entries.slice(from);
  const heartbeats = seen.filter(isHeartbeat).length;
  const expected = Math.floor(HOLD_MS / SSE_HEARTBEAT_MS);

  if (seen.some(isClosed)) {
    throw new Error(`${lane.proxy.service} cut the stream while it was silent.`);
  }

  if (heartbeats < expected) {
    throw new Error(`${lane.proxy.service} delivered ${heartbeats} heartbeat(s) instead of ${expected}.`);
  }
}

/**
 * Cuts a stream with an action, then checks that the subscriber reconnects and receives a new signal.
 *
 * @param from - Index of the entries before the cut.
 * @param groupId - Group named in the signal after the resume.
 * @returns The delay of the signal after the resume.
 */
async function checkResume(lane: Lane, from: number, groupId: string): Promise<number> {
  const closed = await lane.subscriber.waitFor(isClosed, from, READY_DEADLINE_MS);

  await lane.subscriber.waitFor(isReady, lane.subscriber.entries.indexOf(closed), READY_DEADLINE_MS);

  return checkSignal(lane, groupId);
}

/** Checks that a proxy answers a private route itself, without forwarding it to the server, which answers it. */
async function checkPrivatePath(lane: Lane, path: string): Promise<void> {
  const response = await fetch(`${lane.baseUrl}${path}`, { headers: HEADERS });

  await response.body?.cancel();

  if (response.status !== PRIVATE_PATH_STATUS) {
    throw new Error(`${lane.proxy.service} answered ${path} with ${response.status}, not ${PRIVATE_PATH_STATUS}.`);
  }
}

/** Checks that a proxy forwards the security headers of the server, neither repeated nor replaced, and its HSTS. */
async function checkSecurityHeaders(lane: Lane): Promise<void> {
  const sent = await fetch(`http://127.0.0.1:${SERVER_PORT}${HEALTH_PATH}`);
  const received = await fetch(`${lane.baseUrl}${HEALTH_PATH}`, { headers: HEADERS });
  const expected = new Map<string, string | null>(
    SERVER_SECURITY_HEADERS.map((name) => [name, sent.headers.get(name)]),
  );

  expected.set("strict-transport-security", lane.proxy.strictTransportSecurity);
  await Promise.all([sent.body?.cancel(), received.body?.cancel()]);

  for (const [name, value] of expected) {
    if (received.headers.get(name) !== value) {
      throw new Error(`${lane.proxy.service} answered ${name} with ${received.headers.get(name)}, not ${value}.`);
    }
  }
}

/**
 * Runs the checks that do not cut anything on one proxy.
 *
 * They are the private routes, the security headers, the first signal, the silent hold and the signal after the hold.
 */
async function checkLane(lane: Lane): Promise<void> {
  const name = lane.proxy.service;

  await waitForProxy(lane);
  await Promise.all(PRIVATE_PATHS.map(async (path) => await checkPrivatePath(lane, path)));
  report(`${name}: ${PRIVATE_PATHS.join(" and ")} kept private.`);
  await checkSecurityHeaders(lane);
  report(`${name}: security headers forwarded as the server sends them.`);
  lane.subscriber.start();
  await lane.subscriber.waitFor(isReady, 0, READY_DEADLINE_MS);
  report(`${name}: signal received in ${await checkSignal(lane, `${name}-first`)} ms.`);
  await checkHold(lane);
  report(`${name}: stream still open after ${HOLD_MS / MS_PER_SECOND} s of heartbeats only.`);
  report(`${name}: signal received in ${await checkSignal(lane, `${name}-after-hold`)} ms after the hold.`);
}

/**
 * Cuts every stream with an action, then checks that each subscriber resumes and receives a new signal.
 *
 * @param cause - What cut the streams, for the report and the signal names.
 * @param cut - Action that cuts the streams.
 */
async function checkCut(lanes: Lane[], cause: string, cut: () => Promise<void>): Promise<void> {
  const marks = lanes.map((lane) => lane.subscriber.entries.length);

  await cut();
  await Promise.all(
    lanes.map(async (lane, index) => {
      const name = lane.proxy.service;
      const delay = await checkResume(lane, marks[index] ?? 0, `${name}-after-${cause.replaceAll(" ", "-")}`);

      report(`${name}: signal received in ${delay} ms after a ${cause}.`);
    }),
  );
}

/** Starts the server and the proxies, runs every check, then stops everything. */
async function main(): Promise<void> {
  const lanes: Lane[] = PROXIES.map((proxy) => {
    const baseUrl = `http://127.0.0.1:${proxy.port}`;

    return { proxy, baseUrl, subscriber: new Subscriber(`${baseUrl}${EVENTS_PATH}?user=${proxy.service}`, HEADERS) };
  });
  let server = serveEvents();

  try {
    await compose("up", "--detach", "--wait");
    await Promise.all(lanes.map(checkLane));
    await checkCut(lanes, "proxy restart", () => compose("restart"));
    await checkCut(lanes, "server restart", async () => {
      await server.stop(true);
      server = serveEvents();
    });
    report("Every proxy carried the stream, its heartbeats and its signals, and resumed after each cut.");
  } catch (error) {
    await compose("logs");
    throw error;
  } finally {
    await Promise.all(lanes.map((lane) => lane.subscriber.stop()));
    await server.stop(true);
    await compose("down");
  }
}

try {
  await main();
} catch (error) {
  process.stderr.write(`The SSE proxy smoke test failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
