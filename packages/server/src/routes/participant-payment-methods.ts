import { API_TAGS } from "../utils/openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { GroupEnv } from "../middlewares/membership";
import { participantPaymentMethodsParamsSchema, paymentMethodClearListSchema } from "../models/payment-methods";
import { discloseParticipantPaymentMethods } from "../services/payment-method-disclosure";
import { createRouter } from "../utils/router";
import { defineRoute } from "./route-policy";
import type { PaymentMethodsRouterDependencies } from "./payment-methods";
import { errorResponse, groupDeletedResponse, unauthenticatedResponse } from "./responses";

/** Keeps the payment methods in clear out of every cache, of the browser and of any proxy. */
const NO_STORE = "no-store";

const readParticipantPaymentMethodsRoute = defineRoute(
  { access: "member" },
  {
    method: "get",
    operationId: "readParticipantPaymentMethods",
    path: "/groups/{groupId}/participants/{participantId}/payment-methods",
    summary: "Read a participant's payment methods",
    description:
      "Read on demand the payment methods of the account linked to a participant. Only allowed when the " +
      "current settlement plan has a transfer from the reader's participant to that participant (the " +
      "reader is its debtor). Each read is logged for the owner of the payment methods; never cached " +
      "offline.",
    tags: [API_TAGS.paymentMethods.name],
    request: { params: participantPaymentMethodsParamsSchema },
    responses: {
      200: {
        description:
          "Payment methods in clear, in the order their owner added them, one whose value cannot be read left out; " +
          "never to be cached.",
        content: { "application/json": { schema: paymentMethodClearListSchema } },
      },
      401: unauthenticatedResponse,
      404: errorResponse(
        "Unknown group, the caller is not a member of it, no member account is linked to the participant, or the " +
          "caller does not owe it in the settlement plan (code not_found).",
      ),
      410: groupDeletedResponse,
    },
  },
);

/**
 * Creates the route that reads the payment methods of a participant's account for the member who owes it money.
 *
 * @param dependencies - Database, keys of the payment methods and clock.
 * @returns The router, to mount on the versioned API behind the session and membership checks.
 */
export function createParticipantPaymentMethodsRouter(
  dependencies: PaymentMethodsRouterDependencies,
): OpenAPIHono<GroupEnv> {
  const { now } = dependencies;

  return createRouter<GroupEnv>().openapi(
    readParticipantPaymentMethodsRoute,
    async function handleReadParticipantPaymentMethods(c) {
      const paymentMethods = await discloseParticipantPaymentMethods(dependencies, {
        reader: c.var.membership,
        participantId: c.req.valid("param").participantId,
        now: now(),
      });

      c.header("cache-control", NO_STORE);

      return c.json(paymentMethods, 200);
    },
  );
}
