import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { OpenAPIHono } from "@hono/zod-openapi";
import { migrateToLatest } from "../src/db/migrator";
import { paymentMethodClearListSchema, paymentMethodMaskedListSchema } from "../src/models/payment-methods";
import type { PaymentMethodStore } from "../src/models/payment-methods";
import { insertPaymentMethod, listPaymentMethods } from "../src/repositories/payment-methods";
import { reencryptPaymentMethods } from "../src/services/payment-method-reencryption";
import { revealPaymentValue, sealPaymentValue } from "../src/services/payment-method-values";
import { UnknownKeyVersionError, createPaymentMethodKeyRing } from "../src/utils/payment-method-cipher";
import type { PaymentMethodKeyRing } from "../src/utils/payment-method-cipher";
import { bearer, createAccountsApp, signUpAccount } from "./accounts";
import type { TestAccount } from "./accounts";
import { DATABASE_KINDS, openEmptyDatabase } from "./db/databases";
import type { TestDatabase } from "./db/databases";
import { fixedIdSequence } from "./ids";
import {
  OWN_PAYMENT_METHODS_PATH,
  PAYMENT_METHODS_OF_EACH_KIND,
  addPaymentMethodAs,
  debtGroup,
  participantPaymentMethodsPath,
} from "./payment-method-api";
import type { DebtGroup } from "./payment-method-api";
import { SECRET_KEY } from "./required-vars";

/** Signing up the accounts of the file hashes passwords on each database. */
const SETUP_TIMEOUT_MS = 30_000;

const NEW_SECRET = "n".repeat(SECRET_KEY.length);

/** More payment methods than one batch of the re-encryption holds, so that it goes through several. */
const MANY_PAYMENT_METHODS = 250;

const CREATED_AT = 1_767_000_000_000;

const nextId = fixedIdSequence();

const OLD_KEYS = createPaymentMethodKeyRing({
  version: 1,
  secret: SECRET_KEY,
});

/** Keys after the rotation: version 2 encrypts, version 1 is still read until the re-encryption. */
const ROTATED_KEYS = createPaymentMethodKeyRing(
  {
    version: 2,
    secret: NEW_SECRET,
  },
  [
    {
      version: 1,
      secret: SECRET_KEY,
    },
  ],
);

/** Keys once the old secret is dropped. */
const NEW_KEYS = createPaymentMethodKeyRing({
  version: 2,
  secret: NEW_SECRET,
});

describe.each(DATABASE_KINDS)("rotation of the payment method key on %s", (kind) => {
  let database: TestDatabase;
  let creditor: TestAccount;
  let debtor: TestAccount;
  let group: DebtGroup;

  function appWith(keys: PaymentMethodKeyRing): OpenAPIHono {
    return createAccountsApp(database, {
      rateLimits: {},
      paymentMethodKeys: keys,
    });
  }

  function storeWith(keys: PaymentMethodKeyRing): PaymentMethodStore {
    return {
      db: database.db,
      keys,
    };
  }

  async function keyVersions(): Promise<number[]> {
    const rows = await database.db.selectFrom("payment_methods").select("key_version").orderBy("id").execute();

    return rows.map((row) => row.key_version);
  }

  async function readAsDebtor(app: OpenAPIHono): Promise<unknown> {
    const response = await app.request(participantPaymentMethodsPath(group.groupId, group.creditorParticipantId), {
      headers: bearer(debtor.token),
    });

    expect(response.status).toBe(200);

    return await response.json();
  }

  async function listAsCreditor(app: OpenAPIHono): Promise<unknown> {
    const response = await app.request(OWN_PAYMENT_METHODS_PATH, { headers: bearer(creditor.token) });

    expect(response.status).toBe(200);

    return await response.json();
  }

  beforeAll(async () => {
    database = await openEmptyDatabase(kind);
    await migrateToLatest(database);

    const app = appWith(OLD_KEYS);

    creditor = await signUpAccount(app, database, "Creditor");
    debtor = await signUpAccount(app, database, "Debtor");
    group = await debtGroup(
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

    for (const body of PAYMENT_METHODS_OF_EACH_KIND) {
      // oxlint-disable-next-line no-await-in-loop -- the payment methods are added one after the other, in order
      await addPaymentMethodAs(app, creditor, body);
    }
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await database.destroy();
  });

  test("still reads the values of the old key version after the rotation, and writes new ones with the new", async () => {
    const before = await readAsDebtor(appWith(OLD_KEYS));
    const maskedBefore = await listAsCreditor(appWith(OLD_KEYS));
    const rotated = appWith(ROTATED_KEYS);

    expect(await keyVersions()).toEqual([1, 1, 1, 1]);
    expect(paymentMethodClearListSchema.parse(await readAsDebtor(rotated))).toEqual(
      paymentMethodClearListSchema.parse(before),
    );
    expect(paymentMethodMaskedListSchema.parse(await listAsCreditor(rotated))).toEqual(
      paymentMethodMaskedListSchema.parse(maskedBefore),
    );
  });

  test("re-encrypts every value of the old version with the new key, readable without the old secret", async () => {
    const before = await readAsDebtor(appWith(ROTATED_KEYS));

    expect((await reencryptPaymentMethods(storeWith(ROTATED_KEYS))).count).toBe(PAYMENT_METHODS_OF_EACH_KIND.length);
    expect(await keyVersions()).toEqual([2, 2, 2, 2]);
    expect(await readAsDebtor(appWith(NEW_KEYS))).toEqual(before);
    expect((await reencryptPaymentMethods(storeWith(ROTATED_KEYS))).count).toBe(0);
  });

  test("goes through every payment method in several batches", async () => {
    const owner = {
      id: "",
      userId: debtor.userId,
    };

    for (let index = 0; index < MANY_PAYMENT_METHODS; index += 1) {
      const id = nextId();

      // oxlint-disable-next-line no-await-in-loop -- the rows are written one after the other
      await insertPaymentMethod(database.db, {
        id,
        userId: owner.userId,
        kind: "phone",
        label: `Phone ${index}`,
        encryptedValue: sealPaymentValue(
          OLD_KEYS,
          {
            ...owner,
            id,
          },
          `+3361000${String(index).padStart(4, "0")}`,
        ),
        createdAt: CREATED_AT,
      });
    }

    expect((await reencryptPaymentMethods(storeWith(ROTATED_KEYS))).count).toBe(MANY_PAYMENT_METHODS);

    const reencrypted = await listPaymentMethods(database.db, debtor.userId);

    expect(new Set(reencrypted.map((paymentMethod) => paymentMethod.encryptedValue.keyVersion))).toEqual(new Set([2]));
    expect(reencrypted.map((paymentMethod) => revealPaymentValue(NEW_KEYS, paymentMethod))).toEqual(
      Array.from({ length: MANY_PAYMENT_METHODS }, (_unused, index) => `+3361000${String(index).padStart(4, "0")}`),
    );
  });

  test("leaves a value of a version whose secret is no longer given, and reports it", async () => {
    const id = nextId();
    const holder = {
      id,
      userId: creditor.userId,
    };

    await insertPaymentMethod(database.db, {
      ...holder,
      kind: "phone",
      label: "Old phone",
      encryptedValue: sealPaymentValue(OLD_KEYS, holder, "+33611112222"),
      createdAt: CREATED_AT,
    });

    expect(await reencryptPaymentMethods(storeWith(NEW_KEYS))).toEqual({
      count: 0,
      unreadable: [
        {
          id,
          keyVersion: 1,
          error: expect.any(UnknownKeyVersionError),
        },
      ],
    });
    expect((await reencryptPaymentMethods(storeWith(ROTATED_KEYS))).count).toBe(1);
  });
});
