import { config } from "zod";

/**
 * Settings of zod, applied before the generated schemas are built, since each object schema reads them once built.
 *
 * Zod runs without compiling its parsers: compiling needs `eval`, which the content security policy of the server
 * refuses to the web client, and even the check that it is allowed is reported as a violation.
 */
export const zodSettings = config({ jitless: true });
