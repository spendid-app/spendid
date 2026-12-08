import { API_TAGS } from "../utils/openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import type { AccountEnv } from "../middlewares/session";
import {
  paymentMethodInputSchema,
  paymentMethodMaskedListSchema,
  paymentMethodMaskedSchema,
  paymentMethodParamsSchema,
  paymentMethodUpdateSchema,
} from "../models/payment-methods";
import {
  addPaymentMethod,
  deleteOwnPaymentMethod,
  listOwnPaymentMethods,
  updateOwnPaymentMethod,
} from "../services/payment-methods";
import type { PaymentMethodKeyRing } from "../utils/payment-method-cipher";
import { createRouter } from "../utils/router";
import { defineRoute } from "./route-policy";
import type { Clock } from "../utils/time";
import { errorResponse, foreignOriginResponse, payloadTooLargeResponse, unauthenticatedResponse } from "./responses";

const PAYMENT_METHODS_PATH = "/users/me/payment-methods";

const listPaymentMethodsRoute = defineRoute(
  { access: "account" },
  {
    method: "get",
    operationId: "listPaymentMethods",
    path: PAYMENT_METHODS_PATH,
    summary: "List my payment methods",
    description: "List my own payment methods (values masked).",
    tags: [API_TAGS.paymentMethods.name],
    responses: {
      200: {
        description:
          "The payment methods of the account, in the order they were added, values masked. One whose value cannot be " +
          "read is flagged unreadable.",
        content: { "application/json": { schema: paymentMethodMaskedListSchema } },
      },
      401: unauthenticatedResponse,
    },
  },
);

const addPaymentMethodRoute = defineRoute(
  { access: "account" },
  {
    method: "post",
    operationId: "addPaymentMethod",
    path: PAYMENT_METHODS_PATH,
    summary: "Add a payment method",
    description: "Add a payment method (value encrypted at rest).",
    tags: [API_TAGS.paymentMethods.name],
    request: {
      body: {
        required: true,
        content: { "application/json": { schema: paymentMethodInputSchema } },
      },
    },
    responses: {
      201: {
        description: "The payment method, value masked.",
        content: { "application/json": { schema: paymentMethodMaskedSchema } },
      },
      400: errorResponse(
        "The label is invalid, or the value does not follow the rule of its kind: IBAN with valid check digits, E.164 " +
          "phone number, PayPal e-mail address or name, https link (code invalid_request).",
      ),
      401: unauthenticatedResponse,
      403: foreignOriginResponse,
      409: errorResponse("The account already has the maximum number of payment methods (code limit_reached)."),
      413: payloadTooLargeResponse,
    },
  },
);

const updatePaymentMethodRoute = defineRoute(
  { access: "account" },
  {
    method: "patch",
    operationId: "updatePaymentMethod",
    path: `${PAYMENT_METHODS_PATH}/{paymentMethodId}`,
    summary: "Change a payment method",
    description:
      "Change the label, the value with its kind, or both; the identifier is kept. A new value is checked as on the " +
      "addition and encrypted with the current key. Earlier reads stay in the access log, which records who read the " +
      "payment methods and when, not what they held: such a read does not tell whether it saw the former value.",
    tags: [API_TAGS.paymentMethods.name],
    request: {
      params: paymentMethodParamsSchema,
      body: {
        required: true,
        content: { "application/json": { schema: paymentMethodUpdateSchema } },
      },
    },
    responses: {
      200: {
        description: "The payment method once changed, value masked.",
        content: { "application/json": { schema: paymentMethodMaskedSchema } },
      },
      400: errorResponse(
        "Nothing to change, a kind or a value without the other, an invalid label, or a value that does not follow the " +
          "rule of its kind (code invalid_request).",
      ),
      401: unauthenticatedResponse,
      403: foreignOriginResponse,
      404: errorResponse("The account has no payment method with this identifier (code not_found)."),
      413: payloadTooLargeResponse,
    },
  },
);

const deletePaymentMethodRoute = defineRoute(
  { access: "account" },
  {
    method: "delete",
    operationId: "deletePaymentMethod",
    path: `${PAYMENT_METHODS_PATH}/{paymentMethodId}`,
    summary: "Delete a payment method",
    tags: [API_TAGS.paymentMethods.name],
    request: { params: paymentMethodParamsSchema },
    responses: {
      204: { description: "Deleted." },
      401: unauthenticatedResponse,
      403: foreignOriginResponse,
      404: errorResponse("The account has no payment method with this identifier (code not_found)."),
    },
  },
);

/** What the payment method routes need from the server. */
export type PaymentMethodsRouterDependencies = {
  readonly db: Kysely<Database>;
  readonly keys: PaymentMethodKeyRing;
  /** Clock of the timestamps written. */
  readonly now: Clock;
};

/**
 * Creates the routes of the payment methods of the signed-in account: list, addition, change and deletion.
 *
 * @param dependencies - Database, keys of the payment methods and clock.
 * @returns The router, to mount on the versioned API behind the session check.
 */
export function createPaymentMethodsRouter(dependencies: PaymentMethodsRouterDependencies): OpenAPIHono<AccountEnv> {
  const { now } = dependencies;

  return createRouter<AccountEnv>()
    .openapi(listPaymentMethodsRoute, async function handleListPaymentMethods(c) {
      return c.json(await listOwnPaymentMethods(dependencies, c.var.account.userId), 200);
    })
    .openapi(addPaymentMethodRoute, async function handleAddPaymentMethod(c) {
      return c.json(await addPaymentMethod(dependencies, c.var.account.userId, c.req.valid("json"), now()), 201);
    })
    .openapi(updatePaymentMethodRoute, async function handleUpdatePaymentMethod(c) {
      const { paymentMethodId } = c.req.valid("param");

      return c.json(
        await updateOwnPaymentMethod(dependencies, c.var.account.userId, paymentMethodId, c.req.valid("json")),
        200,
      );
    })
    .openapi(deletePaymentMethodRoute, async function handleDeletePaymentMethod(c) {
      await deleteOwnPaymentMethod(dependencies, c.var.account.userId, c.req.valid("param").paymentMethodId);

      return c.body(null, 204);
    });
}
