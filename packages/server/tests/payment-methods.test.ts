import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { PAYMENT_METHOD_KINDS } from "@spendid/shared";
import { migrateToLatest } from "../src/db/migrator";
import { paymentMethodMaskedListSchema, paymentMethodMaskedSchema } from "../src/models/payment-methods";
import { API_PREFIX, OPENAPI_DOC_PATH } from "../src/utils/openapi";
import { createPaymentMethodKeyRing, decryptPaymentValue } from "../src/utils/payment-method-cipher";
import { FOREIGN_ORIGIN, bearer, createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { contractSchema, parseOpenApiDocument } from "./contract";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { errorCode } from "./error-body";
import { documentSchema } from "./openapi-document";
import { OWN_PAYMENT_METHODS_PATH, PAYMENT_METHODS_OF_EACH_KIND, addPaymentMethodAs } from "./payment-method-api";
import type { PaymentMethodBody } from "./payment-method-api";
import { SECRET_KEY } from "./required-vars";

/** Signing up the accounts of the file hashes passwords on each database. */
const SETUP_TIMEOUT_MS = 30_000;

const CREATED_AT = 1_767_000_000_000;

const IBAN: PaymentMethodBody = {
  kind: "iban",
  label: "Main account",
  value: "FR14 2004 1010 0505 0001 3M02 606",
};

const PHONE: PaymentMethodBody = {
  kind: "phone",
  label: "Mobile",
  value: "+33612345678",
};

/** One value of each kind that the rule of its kind refuses. */
const INVALID_VALUES: readonly PaymentMethodBody[] = [
  {
    kind: "iban",
    label: "Bad key",
    value: "FR1520041010050500013M02606",
  },
  {
    kind: "phone",
    label: "Local number",
    value: "0612345678",
  },
  {
    kind: "paypal",
    label: "Not an account",
    value: "jane doe",
  },
  {
    kind: "link",
    label: "Plain http",
    value: "http://pay.example.org/jane",
  },
];

function deletePath(paymentMethodId: string): string {
  return `${OWN_PAYMENT_METHODS_PATH}/${paymentMethodId}`;
}

describe.each(DATABASE_KINDS)("payment methods of the account on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let other: TestAccount;

  async function listAs(account: TestAccount): Promise<unknown> {
    const response = await app.request(OWN_PAYMENT_METHODS_PATH, { headers: bearer(account.token) });

    expect(response.status).toBe(200);

    return await response.json();
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = createAccountsApp(database, {
      rateLimits: {},
      now: () => CREATED_AT,
    });
    owner = await signUpAccount(app, database, "Owner");
    other = await signUpAccount(app, database, "Other");
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test("adds a payment method, answers it masked, and stores its normalized value encrypted", async () => {
    const response = await requestAs(app, "POST", OWN_PAYMENT_METHODS_PATH, owner.token, IBAN);

    expect(response.status).toBe(201);

    const created = paymentMethodMaskedSchema.parse(await response.json());
    const row = await database.db
      .selectFrom("payment_methods")
      .selectAll()
      .where("id", "=", created.id)
      .executeTakeFirstOrThrow();
    const keys = createPaymentMethodKeyRing({
      version: 1,
      secret: SECRET_KEY,
    });

    expect(created).toEqual({
      id: created.id,
      kind: "iban",
      label: "Main account",
      maskedValue: "FR ••• 2606",
      unreadable: false,
    });
    expect(row).toMatchObject({
      user_id: owner.userId,
      kind: "iban",
      label: "Main account",
      key_version: 1,
      created_at: CREATED_AT,
    });
    expect(Buffer.from(row.value_encrypted).includes("FR1420041010050500013M02606")).toBe(false);
    expect(
      decryptPaymentValue(
        keys,
        {
          ciphertext: row.value_encrypted,
          keyVersion: row.key_version,
        },
        {
          paymentMethodId: created.id,
          userId: owner.userId,
        },
      ),
    ).toBe("FR1420041010050500013M02606");
  });

  test("lists only the account's own payment methods, masked, in the order they were added", async () => {
    const account = await signUpAccount(app, database, "Lister");
    const added = [];

    for (const body of PAYMENT_METHODS_OF_EACH_KIND) {
      // oxlint-disable-next-line no-await-in-loop -- the payment methods are added one after the other, in order
      added.push(await addPaymentMethodAs(app, account, body));
    }

    await addPaymentMethodAs(app, other, PHONE);

    const listed = paymentMethodMaskedListSchema.parse(await listAs(account));

    expect(listed).toEqual(added);
    expect(listed.map((paymentMethod) => paymentMethod.kind)).toEqual([...PAYMENT_METHOD_KINDS]);
    expect(JSON.stringify(listed)).not.toContain(PAYMENT_METHODS_OF_EACH_KIND[0]?.value);
  });

  test("deletes a payment method of the account, and answers 404 not_found when it is gone", async () => {
    const account = await signUpAccount(app, database, "Deleter");
    const created = await addPaymentMethodAs(app, account, PHONE);

    expect((await requestAs(app, "DELETE", deletePath(created.id), account.token)).status).toBe(204);
    expect(await listAs(account)).toEqual([]);

    const again = await requestAs(app, "DELETE", deletePath(created.id), account.token);

    expect(again.status).toBe(404);
    expect(await errorCode(again)).toBe("not_found");
  });

  test("answers 404 not_found to the deletion of another account's payment method, and keeps it", async () => {
    const created = await addPaymentMethodAs(app, owner, PHONE);
    const response = await requestAs(app, "DELETE", deletePath(created.id), other.token);

    expect(response.status).toBe(404);
    expect(await errorCode(response)).toBe("not_found");
    expect(paymentMethodMaskedListSchema.parse(await listAs(owner)).map((paymentMethod) => paymentMethod.id)).toContain(
      created.id,
    );
  });

  test.each(INVALID_VALUES)("refuses an invalid $kind with 400 invalid_request, without repeating it", async (body) => {
    const response = await requestAs(app, "POST", OWN_PAYMENT_METHODS_PATH, owner.token, body);
    const text = await response.text();

    expect(response.status).toBe(400);
    expect(text).toContain('"code":"invalid_request"');
    expect(text).not.toContain(body.value);
  });

  test("refuses an empty label with 400 invalid_request", async () => {
    const response = await requestAs(app, "POST", OWN_PAYMENT_METHODS_PATH, owner.token, {
      ...PHONE,
      label: " ",
    });

    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("invalid_request");
  });

  test("refuses an unknown kind with 400 invalid_request, storing nothing", async () => {
    const before = await database.db.selectFrom("payment_methods").select("id").execute();
    const response = await requestAs(app, "POST", OWN_PAYMENT_METHODS_PATH, owner.token, {
      ...PHONE,
      kind: "bitcoin",
    });

    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("invalid_request");
    expect(await database.db.selectFrom("payment_methods").select("id").execute()).toEqual(before);
  });

  test("answers 401 unauthenticated without a session", async () => {
    const created = await addPaymentMethodAs(app, owner, PHONE);
    const responses = [
      await requestAs(app, "GET", OWN_PAYMENT_METHODS_PATH, undefined),
      await requestAs(app, "POST", OWN_PAYMENT_METHODS_PATH, undefined, PHONE),
      await requestAs(app, "DELETE", deletePath(created.id), undefined),
    ];

    expect(await Promise.all(responses.map(async (response) => await errorCode(response)))).toEqual([
      "unauthenticated",
      "unauthenticated",
      "unauthenticated",
    ]);
  });

  test("refuses a write from an origin that is not allowed with 403 forbidden", async () => {
    const response = await app.request(OWN_PAYMENT_METHODS_PATH, {
      method: "POST",
      headers: {
        ...bearer(owner.token),
        origin: FOREIGN_ORIGIN,
        "content-type": "application/json",
      },
      body: JSON.stringify(PHONE),
    });

    expect(response.status).toBe(403);
    expect(await errorCode(response)).toBe("forbidden");
  });

  test("is in the OpenAPI document with the payment method schemas of the API contract", async () => {
    const body: unknown = await (await app.request(`${API_PREFIX}${OPENAPI_DOC_PATH}`)).json();
    const { paths } = documentSchema.parse(body);
    const schemas = parseOpenApiDocument(body).components?.schemas ?? {};

    expect(Object.keys(paths["/users/me/payment-methods"] ?? {}).toSorted()).toEqual(["get", "post"]);
    expect(paths["/users/me/payment-methods/{paymentMethodId}"]).toHaveProperty("delete");

    for (const name of ["PaymentMethodInput", "PaymentMethodMasked"]) {
      const contract = contractSchema(name);

      expect(schemas[name]?.required?.toSorted()).toEqual(contract.required?.toSorted());
      expect(Object.keys(schemas[name]?.properties ?? {}).toSorted()).toEqual(
        Object.keys(contract.properties ?? {}).toSorted(),
      );
      expect(schemas[name]?.properties?.["kind"]?.enum).toEqual(contract.properties?.["kind"]?.enum);
    }
  });
});
