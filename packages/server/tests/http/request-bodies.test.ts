import { describe, expect, test } from "bun:test";
import { readExportedSchemas } from "../support/exported-schemas";

/**
 * Objects of the request bodies that may hold a field the server does not know.
 *
 * Only the body of a batch, around its mutations: a field there holds nothing that the user wrote, and refusing it
 * would block the whole outbox.
 */
const OPEN_OBJECTS: readonly string[] = ["applyMutations"];

describe("bodies of the requests", () => {
  test("refuse a field that the server does not know, at every level", () => {
    /* The routes that name their own server are those of the authentication, whose bodies better-auth reads. */
    const schemas = readExportedSchemas(({ servers, requestBody }) => (servers === undefined ? [requestBody] : []));
    const openObjects = schemas
      .filter(({ schema }) => "properties" in schema && schema["additionalProperties"] !== false)
      .map(({ location }) => location);

    expect(openObjects).toEqual([...OPEN_OBJECTS]);
  });
});
