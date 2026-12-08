import { API_TAGS } from "../utils/openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { MAX_MUTATION_BATCH_BYTES, MAX_MUTATIONS_PER_BATCH } from "@spendid/shared";
import { handleValidationErrors } from "../middlewares/errors";
import type { ClientEnv } from "../middlewares/client-version";
import type { GroupEnv } from "../middlewares/membership";
import { groupParamsSchema } from "../models/groups";
import { mutationBatchResultSchema } from "../models/mutation-results";
import { mutationBatchSchema, mutationSchema } from "../models/mutations";
import { applyMutationBatch } from "../services/mutation-batch";
import type { MutationBatchDependencies } from "../services/mutation-batch";
import { createRouter } from "../utils/router";
import { defineRoute } from "./route-policy";
import {
  clientTooOldResponse,
  errorResponse,
  foreignOriginResponse,
  groupDeletedResponse,
  groupNotFoundResponse,
  unauthenticatedResponse,
} from "./responses";

/** Path of the batch of writes of a group, in the syntax of Hono, for its body limit. */
export const MUTATIONS_PATH = "/groups/:groupId/mutations";

const applyMutationsRoute = defineRoute(
  {
    access: "member",
    bodyLimit: "mutation-batch",
    versioned: true,
  },
  {
    method: "post",
    operationId: "applyMutations",
    path: "/groups/{groupId}/mutations",
    summary: "Apply mutations",
    description: "Apply an ordered batch of writes from the client outbox (idempotent per mutationId).",
    tags: [API_TAGS.synchronization.name],
    request: {
      params: groupParamsSchema,
      body: {
        required: true,
        content: { "application/json": { schema: mutationBatchSchema } },
      },
    },
    responses: {
      200: {
        description:
          "One result per mutation, in order: applied, conflict or rejected, replayed when the mutationId was seen.",
        content: { "application/json": { schema: mutationBatchResultSchema } },
      },
      400: errorResponse(
        `The body is not a list of at most ${MAX_MUTATIONS_PER_BATCH} mutations, each with a mutationId and a type, ` +
          "or the x-spendid-client header is malformed (code invalid_request); an invalid payload is rejected alone.",
      ),
      401: unauthenticatedResponse,
      403: foreignOriginResponse,
      404: groupNotFoundResponse,
      410: groupDeletedResponse,
      413: errorResponse(`The body is larger than ${MAX_MUTATION_BATCH_BYTES} bytes (code payload_too_large).`),
      426: clientTooOldResponse,
    },
  },
);

/**
 * Creates the route of the mutation batch of a group, the only entry point of the client outboxes.
 *
 * @param dependencies - Database, clock, limits and listener of the group log.
 * @returns The router, to mount on the versioned API behind the session and membership checks.
 */
export function createMutationsRouter(dependencies: MutationBatchDependencies): OpenAPIHono<GroupEnv & ClientEnv> {
  // A NUL character in a payload rejects its mutation alone, in the batch, instead of the whole request.
  const router = createRouter<GroupEnv & ClientEnv>(handleValidationErrors);

  router.openAPIRegistry.register("Mutation", mutationSchema);

  return router.openapi(applyMutationsRoute, async function handleApplyMutations(c) {
    const { mutations } = c.req.valid("json");

    const results = await applyMutationBatch(dependencies, c.var.membership, mutations, c.var.knownValues);

    return c.json({ results }, 200);
  });
}
