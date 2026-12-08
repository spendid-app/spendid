import { API_TAGS } from "../utils/openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { AccountEnv } from "../middlewares/session";
import { pageQuerySchema } from "../models/fields";
import { paymentMethodReadPageSchema } from "../models/payment-methods";
import { listOwnPaymentMethodReads } from "../services/payment-method-reads";
import { createRouter } from "../utils/router";
import { defineRoute } from "./route-policy";
import type { PaymentMethodsRouterDependencies } from "./payment-methods";
import { invalidRequestResponse, unauthenticatedResponse } from "./responses";

const listPaymentMethodReadsRoute = defineRoute(
  { access: "account" },
  {
    method: "get",
    operationId: "listPaymentMethodReads",
    path: "/users/me/payment-method-reads",
    summary: "List the reads of my payment methods",
    description: "Access log of my payment methods, newest first (cursor pagination).",
    tags: [API_TAGS.paymentMethods.name],
    request: { query: pageQuerySchema },
    responses: {
      200: {
        description: "One page of the reads of the payment methods of the account by other accounts, newest first.",
        content: { "application/json": { schema: paymentMethodReadPageSchema } },
      },
      400: invalidRequestResponse,
      401: unauthenticatedResponse,
    },
  },
);

/**
 * Creates the route of the access log of the payment methods of the signed-in account.
 *
 * @param dependencies - Database of the server.
 * @returns The router, to mount on the versioned API behind the session check.
 */
export function createPaymentMethodReadsRouter(
  dependencies: PaymentMethodsRouterDependencies,
): OpenAPIHono<AccountEnv> {
  const { db } = dependencies;

  return createRouter<AccountEnv>().openapi(
    listPaymentMethodReadsRoute,
    async function handleListPaymentMethodReads(c) {
      return c.json(await listOwnPaymentMethodReads(db, c.var.account.userId, c.req.valid("query")), 200);
    },
  );
}
