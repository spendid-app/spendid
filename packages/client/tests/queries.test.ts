import { describe, expect, test } from "bun:test";
import { createFetch } from "ofetch";
import { createGroupMutation, getServerInfoQuery } from "../src";
import { createClient, createConfig } from "../src/generated/client";

/** Builds a client whose server answers every request with the given body. */
function clientAnswering(body: unknown): ReturnType<typeof createClient> {
  async function answer(): Promise<Response> {
    return Response.json(body);
  }

  const fetch = Object.assign(answer, { preconnect: globalThis.fetch.preconnect });

  return createClient(createConfig({ baseUrl: "http://spendid.test", ofetch: createFetch({ fetch }) }));
}

/** Runs the Pinia Colada query of the server information against that client, outside any component. */
async function readServerInfo(body: unknown): Promise<unknown> {
  const options = getServerInfoQuery({ client: clientAnswering(body) });

  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the query reads nothing from its context here
  return await options.query({} as Parameters<typeof options.query>[0]);
}

describe("generated Pinia Colada queries", () => {
  test("a query rejects a response that does not match its zod schema", async () => {
    const failure = await readServerInfo({ unexpected: true }).catch((error: unknown) => error);

    expect(failure).toHaveProperty("name", "ZodError");
  });

  test("a mutation rejects a request that does not match its zod schema before it is sent", async () => {
    const { mutation } = createGroupMutation({ client: clientAnswering({}) });
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the invalid body is what the test sends
    const variables = { body: {} } as Parameters<typeof mutation>[0];
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the mutation reads nothing from its context
    const context = {} as Parameters<typeof mutation>[1];

    const failure = await Promise.resolve(mutation(variables, context)).catch((error: unknown) => error);

    expect(failure).toHaveProperty("name", "ZodError");
  });
});
