import { paymentMethodMaskedListSchema } from "../src/models/payment-methods";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { PaymentMethodKind } from "@spendid/shared";
import type { Kysely } from "kysely";
import type { Database } from "../src/db/schema";
import { groupSchema } from "../src/models/groups";
import { paymentMethodMaskedSchema, paymentMethodReadPageSchema } from "../src/models/payment-methods";
import type { PaymentMethodMasked, PaymentMethodReadPage } from "../src/models/payment-methods";
import { API_PREFIX } from "../src/utils/openapi";
import { createPaymentMethodKeyRing } from "../src/utils/payment-method-cipher";
import { bearer, requestAs } from "./accounts";
import type { TestAccount } from "./accounts";
import { evenExpense, upsertExpense } from "./expense-mutations";
import { groupPath, ownerGroup } from "./group-api";
import { joinPath } from "./invitation-api";
import { jsonOf } from "./json-response";
import { SECRET_KEY } from "./required-vars";

/** Path of the payment methods of the signed-in account. */
export const OWN_PAYMENT_METHODS_PATH = `${API_PREFIX}/users/me/payment-methods`;

/** Path of the access log of the payment methods of the signed-in account. */
export const PAYMENT_METHOD_READS_PATH = `${API_PREFIX}/users/me/payment-method-reads`;

/** Body of `POST /v1/users/me/payment-methods`. */
export type PaymentMethodBody = {
  readonly kind: PaymentMethodKind;
  readonly label: string;
  readonly value: string;
};

/** One valid payment method of each kind, values already normalized, each found in no other test data. */
export const PAYMENT_METHODS_OF_EACH_KIND: readonly PaymentMethodBody[] = [
  { kind: "iban", label: "Main account", value: "GB82WEST12345698765432" },
  { kind: "phone", label: "Mobile", value: "+33698765432" },
  { kind: "paypal", label: "PayPal", value: "creditor.paypal@example.net" },
  { kind: "link", label: "Pay me", value: "https://pay.example.net/creditor-handle" },
];

/** One value of each kind that the rule of its kind refuses. */
export const INVALID_PAYMENT_METHODS: readonly PaymentMethodBody[] = [
  { kind: "iban", label: "Bad key", value: "FR1520041010050500013M02606" },
  { kind: "phone", label: "Local number", value: "0612345678" },
  { kind: "paypal", label: "Not an account", value: "jane doe" },
  { kind: "link", label: "Plain http", value: "http://pay.example.org/jane" },
];

const NEW_SECRET = "n".repeat(SECRET_KEY.length);

/** Keys of the application before any rotation. */
export const OLD_KEYS = createPaymentMethodKeyRing({ version: 1, secret: SECRET_KEY });

/** Keys after a rotation: version 2 encrypts, version 1 is still read until the re-encryption. */
export const ROTATED_KEYS = createPaymentMethodKeyRing({ version: 2, secret: NEW_SECRET }, [
  { version: 1, secret: SECRET_KEY },
]);

/** Keys once the old secret is dropped. */
export const NEW_KEYS = createPaymentMethodKeyRing({ version: 2, secret: NEW_SECRET });

/** Accounts of a debt: the creditor creates the group, the debtor joins it and owes the creditor. */
export type DebtParties = {
  readonly creditor: TestAccount;
  readonly debtor: TestAccount;
};

/** Identifiers of the group of a debt and of the expense that creates it. */
export type DebtIds = {
  readonly groupId: string;
  readonly expenseId: string;
};

/** A group of two members, the creditor and the debtor, where the debtor owes the creditor. */
export type DebtGroup = {
  readonly groupId: string;
  readonly creditorParticipantId: string;
  readonly debtorParticipantId: string;
};

/**
 * Builds the path of the read of the payment methods of the account linked to a participant.
 *
 * @param groupId - Group of the participant.
 * @param participantId - Participant whose account's payment methods are read.
 * @returns The path, with the prefix of the versioned API.
 */
export function participantPaymentMethodsPath(groupId: string, participantId: string): string {
  return groupPath(groupId, `/participants/${participantId}/payment-methods`);
}

/**
 * Builds the path of one payment method of the signed-in account.
 *
 * @param paymentMethodId - Payment method.
 * @returns The path, with the prefix of the versioned API.
 */
export function paymentMethodPath(paymentMethodId: string): string {
  return `${OWN_PAYMENT_METHODS_PATH}/${paymentMethodId}`;
}

/**
 * Adds a payment method to an account through the API.
 *
 * @param app - Application to call.
 * @param account - Account to add the payment method to.
 * @param body - Payment method to add.
 * @returns The payment method, value masked.
 * @throws {Error} The addition did not answer 201.
 */
export async function addPaymentMethodAs(
  app: OpenAPIHono,
  account: TestAccount,
  body: PaymentMethodBody,
): Promise<PaymentMethodMasked> {
  const response = await requestAs(app, "POST", OWN_PAYMENT_METHODS_PATH, account.token, body);

  return paymentMethodMaskedSchema.parse(await jsonOf(response, 201));
}

/**
 * Reads one page of the access log of the payment methods of an account.
 *
 * @param app - Application to call.
 * @param account - Owner of the payment methods.
 * @param query - Query string of the page, without its question mark; none for the first page.
 * @returns The page.
 * @throws {Error} The read did not answer 200.
 */
export async function readAccessLog(
  app: OpenAPIHono,
  account: TestAccount,
  query = "",
): Promise<PaymentMethodReadPage> {
  const response = await app.request(`${PAYMENT_METHOD_READS_PATH}?${query}`, { headers: bearer(account.token) });

  return paymentMethodReadPageSchema.parse(await jsonOf(response, 200));
}

/**
 * Creates a group where the debtor owes the creditor.
 *
 * The creditor creates the group through the API, the debtor joins it, and the creditor pays an expense shared by both.
 *
 * @param app - Application to call.
 * @param db - Database of the application.
 * @param members - Creditor, who creates the group, and debtor, who joins it.
 * @param ids - Identifiers of the group and of the expense.
 * @returns The group and the participant of each.
 */
export async function debtGroup(
  app: OpenAPIHono,
  db: Kysely<Database>,
  members: DebtParties,
  ids: DebtIds,
): Promise<DebtGroup> {
  const [group, token] = await ownerGroup(app, db, members.creditor, ids.groupId);
  const joined = await requestAs(app, "POST", joinPath(token), members.debtor.token, { newParticipantName: "Debtor" });

  const debtorParticipantId = groupSchema.parse(await jsonOf(joined, 200)).participantId;

  await upsertExpense(db, group.id, {
    entityId: ids.expenseId,
    expense: evenExpense(group.participantId, [group.participantId, debtorParticipantId]),
  });

  return { groupId: group.id, creditorParticipantId: group.participantId, debtorParticipantId };
}

/**
 * Reads the payment methods of an account as it lists them, which must answer 200.
 *
 * @param app - Application to call.
 * @param account - Account that lists its own payment methods.
 * @returns The body of the response, unparsed.
 * @throws {Error} The route did not answer 200.
 */
export async function readOwnPaymentMethods(app: OpenAPIHono, account: TestAccount): Promise<unknown> {
  const response = await app.request(OWN_PAYMENT_METHODS_PATH, { headers: bearer(account.token) });

  return await jsonOf(response, 200);
}

/**
 * Lists the payment methods of an account, parsed by the response schema of the route.
 *
 * @param app - Application to call.
 * @param account - Account that lists its own payment methods.
 * @returns The masked payment methods.
 * @throws {Error} The route did not answer 200.
 */
export async function listOwnPaymentMethods(app: OpenAPIHono, account: TestAccount): Promise<PaymentMethodMasked[]> {
  return paymentMethodMaskedListSchema.parse(await readOwnPaymentMethods(app, account));
}

/**
 * Reads the version of the key of every stored payment method, in the order of their identifiers.
 *
 * @param db - Database of the payment methods.
 * @returns The versions.
 */
export async function readKeyVersions(db: Kysely<Database>): Promise<number[]> {
  const rows = await db.selectFrom("payment_methods").select("key_version").orderBy("id").execute();

  return rows.map((row) => row.key_version);
}
