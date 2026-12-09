import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { PaymentMethodKind } from "@spendid/shared";
import { migrateToLatest } from "../src/db/migrator";
import {
  paymentMethodClearListSchema,
  paymentMethodMaskedListSchema,
  paymentMethodMaskedSchema,
} from "../src/models/payment-methods";
import type { PaymentMethodMasked, PaymentMethodStore } from "../src/models/payment-methods";
import { listPaymentMethods } from "../src/repositories/payment-methods";
import type { StoredPaymentMethod } from "../src/repositories/payment-methods";
import { reencryptPaymentMethods } from "../src/services/payment-method-reencryption";
import { revealPaymentValue } from "../src/services/payment-method-vault";
import type { PaymentMethodKeyRing } from "../src/utils/payment-method-cipher";
import { FOREIGN_ORIGIN, bearer, createAccountsApp, requestAs, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { actingBeforeTransaction } from "./db/interleaved";
import { errorCode } from "./error-body";
import { fixedIdSequence } from "./ids";
import {
  INVALID_PAYMENT_METHODS,
  NEW_KEYS,
  OLD_KEYS,
  OWN_PAYMENT_METHODS_PATH,
  PAYMENT_METHODS_OF_EACH_KIND,
  ROTATED_KEYS,
  addPaymentMethodAs,
  debtGroup,
  participantPaymentMethodsPath,
  paymentMethodPath,
  readAccessLog,
} from "./payment-method-api";
import type { PaymentMethodBody } from "./payment-method-api";
import { SETUP_TIMEOUT_MS } from "./timeouts";

const NEW_LABEL = "Savings";

const PHONE: PaymentMethodBody = {
  kind: "phone",
  label: "Mobile",
  value: "+33612345678",
};

const NEW_PHONE = {
  kind: "phone",
  value: "+33711223344",
} as const;

/** A new value of one kind as its owner types it, and what the server makes of it. */
type NewValue = {
  readonly kind: PaymentMethodKind;
  readonly typed: string;
  readonly stored: string;
  readonly maskedValue: string;
};

const NEW_VALUES: readonly NewValue[] = [
  {
    kind: "iban",
    typed: "fr14 2004 1010 0505 0001 3m02 606",
    stored: "FR1420041010050500013M02606",
    maskedValue: "FR ••• 2606",
  },
  {
    kind: "phone",
    typed: "+33 7 11 22 33 44",
    stored: NEW_PHONE.value,
    maskedValue: "••• 44",
  },
  {
    kind: "paypal",
    typed: "  new.account@example.com ",
    stored: "new.account@example.com",
    maskedValue: "n•••@example.com",
  },
  {
    kind: "link",
    typed: "https://pay.example.com/new-handle",
    stored: "https://pay.example.com/new-handle",
    maskedValue: "pay.example.com/•••",
  },
];

/** Bodies that the schema of an edit refuses, whatever the payment method. */
const REFUSED_BODIES: readonly (readonly [reason: string, body: object])[] = [
  ["nothing to change", {}],
  ["a kind without its value", { kind: "iban" }],
  ["a value without its kind", { value: "+33711223344" }],
  [
    "a new label with a value without its kind",
    {
      label: NEW_LABEL,
      value: "+33711223344",
    },
  ],
  ["an empty label", { label: " " }],
  [
    "an unknown kind",
    {
      kind: "bitcoin",
      value: "+33711223344",
    },
  ],
];

const nextId = fixedIdSequence();

describe.each(DATABASE_KINDS)("edit of a payment method on %s", (kind) => {
  let database: TestDatabase;
  let app: OpenAPIHono;
  let owner: TestAccount;
  let other: TestAccount;

  function appWith(keys: PaymentMethodKeyRing): OpenAPIHono {
    return createAccountsApp(database, {
      rateLimits: {},
      paymentMethodKeys: keys,
    });
  }

  async function edit(account: TestAccount, paymentMethodId: string, body: object, on = app): Promise<Response> {
    return await requestAs(on, "PATCH", paymentMethodPath(paymentMethodId), account.token, body);
  }

  async function editOwn(paymentMethodId: string, body: object, on = app): Promise<PaymentMethodMasked> {
    const response = await edit(owner, paymentMethodId, body, on);

    expect(response.status).toBe(200);

    return paymentMethodMaskedSchema.parse(await response.json());
  }

  async function listAs(account: TestAccount): Promise<PaymentMethodMasked[]> {
    const response = await app.request(OWN_PAYMENT_METHODS_PATH, { headers: bearer(account.token) });

    return paymentMethodMaskedListSchema.parse(await response.json());
  }

  async function stored(paymentMethodId: string): Promise<StoredPaymentMethod> {
    const found = (await listPaymentMethods(database.db, owner.userId)).find(({ id }) => id === paymentMethodId);

    if (found === undefined) {
      throw new Error(`The owner has no payment method ${paymentMethodId}.`);
    }

    return found;
  }

  function storeWith(keys: PaymentMethodKeyRing): PaymentMethodStore {
    return {
      db: database.db,
      keys,
    };
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);
    app = appWith(OLD_KEYS);
    owner = await signUpAccount(app, database, "Owner");
    other = await signUpAccount(app, database, "Other");
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  beforeEach(async () => {
    // An account holds a limited number of payment methods, fewer than the tests of the file add.
    await database.db.deleteFrom("payment_methods").execute();
  });

  test("changes the label alone, keeping the identifier and the stored value", async () => {
    const created = await addPaymentMethodAs(app, owner, PHONE);
    const before = await stored(created.id);
    const edited = await editOwn(created.id, { label: ` ${NEW_LABEL} ` });

    expect(edited).toEqual({
      ...created,
      label: NEW_LABEL,
    });
    expect(await stored(created.id)).toEqual({
      ...before,
      label: NEW_LABEL,
    });
  });

  test.each(NEW_VALUES)(
    "replaces the value of a $kind, normalized, encrypted and answered masked",
    async (newValue) => {
      const body = PAYMENT_METHODS_OF_EACH_KIND.find((paymentMethod) => paymentMethod.kind === newValue.kind) ?? PHONE;
      const created = await addPaymentMethodAs(app, owner, body);
      const response = await edit(owner, created.id, {
        kind: newValue.kind,
        value: newValue.typed,
      });
      const text = await response.text();

      expect(response.status).toBe(200);
      expect(paymentMethodMaskedSchema.parse(JSON.parse(text))).toEqual({
        ...created,
        maskedValue: newValue.maskedValue,
      });
      expect(text).not.toContain(newValue.stored);

      const row = await stored(created.id);

      expect(Buffer.from(row.encryptedValue.ciphertext).includes(newValue.stored)).toBe(false);
      expect(revealPaymentValue(OLD_KEYS, row)).toEqual({ value: newValue.stored });
    },
  );

  test("turns a payment method into another kind, keeping its identifier and its place in the list", async () => {
    const account = await signUpAccount(app, database, "Switcher");
    const first = await addPaymentMethodAs(app, account, PHONE);
    const second = await addPaymentMethodAs(app, account, PHONE);
    const response = await edit(account, first.id, {
      kind: "paypal",
      label: NEW_LABEL,
      value: "switcher",
    });

    expect(response.status).toBe(200);
    expect(await listAs(account)).toEqual([
      {
        id: first.id,
        kind: "paypal",
        label: NEW_LABEL,
        maskedValue: "s•••",
        unreadable: false,
      },
      second,
    ]);
  });

  test.each(INVALID_PAYMENT_METHODS)(
    "refuses an invalid $kind with 400 invalid_request, without repeating it, and changes nothing",
    async (body) => {
      const created = await addPaymentMethodAs(app, owner, PHONE);
      const before = await stored(created.id);
      const response = await edit(owner, created.id, body);
      const text = await response.text();

      expect(response.status).toBe(400);
      expect(text).toContain('"code":"invalid_request"');
      expect(text).not.toContain(body.value);
      expect(await stored(created.id)).toEqual(before);
    },
  );

  test.each(REFUSED_BODIES)("refuses %s with 400 invalid_request, and changes nothing", async (_reason, body) => {
    const created = await addPaymentMethodAs(app, owner, PHONE);
    const before = await stored(created.id);
    const response = await edit(owner, created.id, body);

    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("invalid_request");
    expect(await stored(created.id)).toEqual(before);
  });

  test("answers another account's identifier like an unknown one, and changes nothing", async () => {
    const created = await addPaymentMethodAs(app, owner, PHONE);
    const before = await stored(created.id);
    const change = {
      ...NEW_PHONE,
      label: NEW_LABEL,
    };
    const foreign = await edit(other, created.id, change);
    const unknown = await edit(other, nextId(), change);

    expect([foreign.status, unknown.status]).toEqual([404, 404]);

    const answer = await foreign.text();

    expect(answer).toContain('"code":"not_found"');
    expect(answer).toBe(await unknown.text());
    expect(await stored(created.id)).toEqual(before);
    expect((await edit(owner, created.id, change)).status).toBe(200);
  });

  test("answers 401 unauthenticated without a session", async () => {
    const created = await addPaymentMethodAs(app, owner, PHONE);
    const response = await requestAs(app, "PATCH", paymentMethodPath(created.id), undefined, { label: NEW_LABEL });

    expect(response.status).toBe(401);
    expect(await errorCode(response)).toBe("unauthenticated");
  });

  test("refuses an edit from an origin that is not allowed with 403 forbidden", async () => {
    const created = await addPaymentMethodAs(app, owner, PHONE);
    const response = await app.request(paymentMethodPath(created.id), {
      method: "PATCH",
      headers: {
        ...bearer(owner.token),
        origin: FOREIGN_ORIGIN,
        "content-type": "application/json",
      },
      body: JSON.stringify({ label: NEW_LABEL }),
    });

    expect(response.status).toBe(403);
    expect(await errorCode(response)).toBe("forbidden");
  });

  test("gives the debtor the new value, and keeps the earlier reads in the access log as they were", async () => {
    const creditor = await signUpAccount(app, database, "Creditor");
    const debtor = await signUpAccount(app, database, "Debtor");
    const created = await addPaymentMethodAs(app, creditor, PHONE);
    const group = await debtGroup(
      app,
      database.db,
      {
        creditor,
        debtor,
      },
      {
        groupId: nextId(),
        expenseId: nextId(),
      },
    );
    const path = participantPaymentMethodsPath(group.groupId, group.creditorParticipantId);

    await app.request(path, { headers: bearer(debtor.token) });

    const before = await readAccessLog(app, creditor);

    expect(before.items).toHaveLength(1);
    expect((await edit(creditor, created.id, NEW_PHONE)).status).toBe(200);
    expect(await readAccessLog(app, creditor)).toEqual(before);

    const after = await app.request(path, { headers: bearer(debtor.token) });

    expect(paymentMethodClearListSchema.parse(await after.json())).toEqual([
      {
        ...NEW_PHONE,
        label: PHONE.label,
      },
    ]);
    expect((await readAccessLog(app, creditor)).items.slice(1)).toEqual(before.items);
  });

  test("renames a payment method whose value cannot be read, which stays unreadable", async () => {
    const created = await addPaymentMethodAs(app, owner, PHONE);

    await database.db
      .updateTable("payment_methods")
      .set({ value_encrypted: Buffer.alloc(40) })
      .where("id", "=", created.id)
      .execute();

    expect(await editOwn(created.id, { label: NEW_LABEL })).toEqual({
      id: created.id,
      kind: "phone",
      label: NEW_LABEL,
      maskedValue: "•••",
      unreadable: true,
    });
  });

  test("makes a payment method whose value cannot be read readable again with a new value", async () => {
    const created = await addPaymentMethodAs(app, owner, PHONE);

    await database.db
      .updateTable("payment_methods")
      .set({ value_encrypted: Buffer.alloc(40) })
      .where("id", "=", created.id)
      .execute();

    expect(await editOwn(created.id, NEW_PHONE)).toEqual({
      ...created,
      maskedValue: "••• 44",
    });
    expect(revealPaymentValue(OLD_KEYS, await stored(created.id))).toEqual({ value: NEW_PHONE.value });
  });

  test("encrypts a new value with the current key, and leaves a renamed one to the re-encryption", async () => {
    const replaced = await addPaymentMethodAs(app, owner, PHONE);
    const renamed = await addPaymentMethodAs(app, owner, PHONE);
    const rotated = appWith(ROTATED_KEYS);

    await editOwn(replaced.id, NEW_PHONE, rotated);
    await editOwn(renamed.id, { label: NEW_LABEL }, rotated);

    expect((await stored(replaced.id)).encryptedValue.keyVersion).toBe(ROTATED_KEYS.currentVersion);
    expect((await stored(renamed.id)).encryptedValue.keyVersion).toBe(OLD_KEYS.currentVersion);

    await reencryptPaymentMethods(storeWith(ROTATED_KEYS));

    expect(revealPaymentValue(NEW_KEYS, await stored(replaced.id))).toEqual({ value: NEW_PHONE.value });
    expect(revealPaymentValue(NEW_KEYS, await stored(renamed.id))).toEqual({ value: PHONE.value });
  });

  test("keeps a value edited while the re-encryption was about to write the former one", async () => {
    const created = await addPaymentMethodAs(app, owner, PHONE);
    const rotated = appWith(ROTATED_KEYS);

    await reencryptPaymentMethods({
      db: actingBeforeTransaction(database.db, async () => {
        await editOwn(created.id, NEW_PHONE, rotated);
      }),
      keys: ROTATED_KEYS,
    });

    expect(revealPaymentValue(NEW_KEYS, await stored(created.id))).toEqual({ value: NEW_PHONE.value });
  });
});
