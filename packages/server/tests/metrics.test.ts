import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { migrateToLatest } from "../src/db/migrator";
import { insertJob } from "../src/repositories/jobs";
import { SERVER_INFO_PATH } from "../src/routes/server-info";
import { METRICS_PATH } from "../src/routes/metrics";
import { API_PREFIX } from "../src/utils/openapi";
import { PROMETHEUS_CONTENT_TYPE } from "../src/utils/prometheus";
import { MS_PER_DAY, MS_PER_MINUTE } from "../src/utils/time";
import { ALICE, createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { errorCode } from "./error-body";
import { subscribe } from "./event-stream";
import { groupPath, ownerGroup } from "./group-api";
import { fixedIdSequence } from "./ids";
import { joinPath, previewPath } from "./invitation-api";

/** Signing up the accounts of the file hashes a password on each database. */
const SETUP_TIMEOUT_MS = 30_000;

const METRICS_TOKEN = "metrics-token-of-the-tests-0123456789";

/** A line of the text format: name, labels and value. */
type Sample = {
  readonly name: string;
  readonly labels: Readonly<Record<string, string>>;
  readonly value: number;
};

const SAMPLE_LINE = /^(?<name>[a-z_]+)(?:\{(?<labels>.*)\})? (?<value>\S+)$/;

const LABEL_PAIR = /(?<name>[a-z_]+)="(?<value>(?:[^"\\]|\\.)*)"/g;

function parseLabels(text: string | undefined): Record<string, string> {
  return Object.fromEntries([...(text ?? "").matchAll(LABEL_PAIR)].map((match) => [match[1], match[2]]));
}

function parseSamples(text: string): Sample[] {
  return text
    .split("\n")
    .filter((line) => line !== "" && !line.startsWith("#"))
    .map((line) => {
      const match = SAMPLE_LINE.exec(line);

      if (match?.groups === undefined) {
        throw new Error(`The metrics line "${line}" is not in the text format.`);
      }

      return {
        name: match.groups["name"] ?? "",
        labels: parseLabels(match.groups["labels"]),
        value: Number(match.groups["value"]),
      };
    });
}

function valueOf(samples: readonly Sample[], name: string): number | undefined {
  return samples.find((sample) => sample.name === name)?.value;
}

async function scrape(app: OpenAPIHono, token: string = METRICS_TOKEN): Promise<Response> {
  return await app.request(METRICS_PATH, { headers: { authorization: `Bearer ${token}` } });
}

async function scrapeSamples(app: OpenAPIHono): Promise<Sample[]> {
  const response = await scrape(app);

  expect(response.status).toBe(200);

  return parseSamples(await response.text());
}

describe.each(DATABASE_KINDS)("GET /metrics on %s", (kind) => {
  const nextId = fixedIdSequence();
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, { rateLimits: {} }, { metrics: { token: METRICS_TOKEN } });
    owner = await signUpAccount(app, database, "Owner");
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test("answers like an unknown route when METRICS_TOKEN is not set", async () => {
    const disabled = createAccountsApp(database);
    const metrics = await disabled.request(METRICS_PATH, { headers: { authorization: `Bearer ${METRICS_TOKEN}` } });
    const unknown = await disabled.request("/no-such-route");

    expect(metrics.status).toBe(404);
    expect(await metrics.json()).toEqual(await unknown.json());
  });

  test("answers 401 without the token, with another token, or with a token sent otherwise", async () => {
    const refused = await Promise.all([
      app.request(METRICS_PATH),
      scrape(app, "wrong"),
      scrape(app, `${METRICS_TOKEN.slice(0, -1)}x`),
      scrape(app, `${METRICS_TOKEN}x`),
      app.request(METRICS_PATH, { headers: { authorization: `Basic ${METRICS_TOKEN}` } }),
    ]);

    expect(refused.map((response) => [response.status, response.headers.get("www-authenticate")])).toEqual(
      refused.map(() => [401, "Bearer"]),
    );
    expect(await Promise.all(refused.map(errorCode))).toEqual(refused.map(() => "unauthenticated"));
  });

  test("serves the text format with the token", async () => {
    const response = await scrape(app);
    const text = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(PROMETHEUS_CONTENT_TYPE);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(text).toContain("# TYPE spendid_http_requests_total counter");
    expect(text).toContain("# TYPE spendid_http_request_duration_seconds histogram");
    expect(text).toContain("# TYPE spendid_sse_connections gauge");
    expect(text).toContain("# TYPE spendid_jobs_due gauge");
  });

  test("counts requests by method, route pattern and status, and their durations", async () => {
    const groupId = nextId();

    await ownerGroup(app, database.db, owner, groupId);
    await requestAs(app, "GET", groupPath(groupId), owner.token);
    await requestAs(app, "GET", groupPath(nextId()), owner.token);
    await app.request(`${API_PREFIX}${SERVER_INFO_PATH}`);

    const samples = await scrapeSamples(app);
    const groupReads = samples.filter(
      (sample) =>
        sample.name === "spendid_http_requests_total" &&
        sample.labels["method"] === "GET" &&
        sample.labels["route"] === "/v1/groups/:groupId",
    );

    expect(Object.fromEntries(groupReads.map((sample) => [sample.labels["status"], sample.value]))).toEqual({
      200: 1,
      404: 1,
    });

    expect(
      samples.find((sample) => sample.name === "spendid_http_requests_total" && sample.labels["route"] === "/v1/server")
        ?.value,
    ).toBe(1);

    const durations = samples.filter(
      (sample) =>
        sample.name === "spendid_http_request_duration_seconds_count" &&
        sample.labels["route"] === "/v1/groups/:groupId",
    );

    expect(durations).toEqual([
      {
        name: "spendid_http_request_duration_seconds_count",
        labels: {
          method: "GET",
          route: "/v1/groups/:groupId",
        },
        value: 2,
      },
    ]);
  });

  test("holds no path, identifier, token or text sent by a user", async () => {
    const groupId = nextId();
    const [, joinToken] = await ownerGroup(app, database.db, owner, groupId);
    const member = await signUpAccount(app, database, "Zoé Secretname");

    await requestAs(app, "GET", previewPath(joinToken), member.token);
    await requestAs(app, "POST", joinPath(joinToken), member.token, { newParticipantName: "Private Participant" });
    await requestAs(app, "GET", `${groupPath(groupId)}/no-such-part`, owner.token);
    await requestAs(app, "GET", `/v1/unknown/${groupId}/${joinToken}?email=${ALICE.email}`, owner.token);
    await app.request(`/${joinToken}`, { method: "PROPFIND" });

    const text = await (await scrape(app)).text();
    const routes = new Set(parseSamples(text).flatMap((sample) => sample.labels["route"] ?? []));
    const methods = new Set(parseSamples(text).flatMap((sample) => sample.labels["method"] ?? []));

    for (const secret of [groupId, joinToken, owner.userId, member.userId, "Secretname", "Private", "Flat", "@"]) {
      expect(text).not.toContain(secret);
    }

    for (const route of routes) {
      expect(route).toMatch(/^\/[a-zA-Z0-9/:*.-]*$/);
    }

    expect(methods).toContain("OTHER");
    expect(methods).not.toContain("PROPFIND");
  });

  test("tells how many event streams are open", async () => {
    const reader = await subscribe(app, owner.token);

    try {
      expect(valueOf(await scrapeSamples(app), "spendid_sse_connections")).toBe(1);
    } finally {
      await reader.close();
    }
  });

  test("tells how many queued jobs are due, not those to run later", async () => {
    const now = Date.now();

    await Promise.all(
      [now - MS_PER_MINUTE, now - MS_PER_MINUTE, now + MS_PER_DAY].map(
        async (runAt) =>
          await insertJob(database.db, {
            id: nextId(),
            type: "metrics-test",
            payload: "{}",
            runAt,
            createdAt: now,
          }),
      ),
    );

    expect(valueOf(await scrapeSamples(app), "spendid_jobs_due")).toBe(2);
  });
});
