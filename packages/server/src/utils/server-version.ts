import { z } from "@hono/zod-openapi";
import rootManifest from "../../../../package.json" with { type: "json" };

/** Pattern of a version, `major.minor.patch`. */
export const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;

/**
 * Version of the server, `major.minor.patch`, read from the `version` of the root `package.json`.
 *
 * That field is the only place the version is written: the image ships the file, and a test checks that the image tag
 * of the Compose files and of the documentation is the same.
 */
export const SERVER_VERSION: string = z.string().regex(VERSION_PATTERN).parse(rootManifest.version);
