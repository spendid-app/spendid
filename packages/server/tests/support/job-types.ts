import type { JobDefinitions } from "../../src/models/jobs";

/**
 * Keeps one job type of the server, so that a runner of a test runs only the job under test.
 *
 * @param definitions - Job definitions of the server.
 * @param type - Type to keep.
 * @returns The definitions of that type alone.
 * @throws {Error} The server has no job of that type.
 */
export function onlyJobType(definitions: JobDefinitions, type: string): JobDefinitions {
  const definition = definitions[type];

  if (definition === undefined) {
    throw new Error(`The server has no job of the type ${type}.`);
  }

  return { [type]: definition };
}
