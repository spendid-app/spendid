import type { OpenAPIHono } from "@hono/zod-openapi";
import { serverInfoSchema } from "../models/server-info";
import { describeServer } from "../services/server-info";
import type { ServerInfoSettings } from "../services/server-info";
import { API_TAGS } from "../utils/openapi";
import { createRouter } from "../utils/router";
import { defineRoute } from "./route-policy";

/** Path of the description of the server, relative to the versioned API. */
export const SERVER_INFO_PATH = "/server";

const serverInfoRoute = defineRoute(
  { access: "public" },
  {
    method: "get",
    operationId: "getServerInfo",
    path: SERVER_INFO_PATH,
    summary: "Describe the server",
    description:
      "The version of the server, its registration mode, push services and effective limits, and the oldest " +
      "accepted version of the mobile app. It needs no session and answers every client, even one too old for the " +
      "synchronization routes, so that the app can tell its user to update.",
    tags: [API_TAGS.instance.name],
    responses: {
      200: {
        description: "What the server runs and accepts.",
        content: { "application/json": { schema: serverInfoSchema } },
      },
    },
  },
);

/**
 * Creates the public route that describes the server.
 *
 * @param settings - Registration mode, limits and oldest accepted client version of the instance.
 */
export function createServerInfoRouter(settings: ServerInfoSettings): OpenAPIHono {
  return createRouter().openapi(serverInfoRoute, function handleServerInfo(c) {
    return c.json(describeServer(settings), 200);
  });
}
