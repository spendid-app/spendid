import { z } from "@hono/zod-openapi";
import rootManifest from "../../../../package.json" with { type: "json" };

export const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;

export const SERVER_VERSION: string = z.string().regex(VERSION_PATTERN).parse(rootManifest.version);
