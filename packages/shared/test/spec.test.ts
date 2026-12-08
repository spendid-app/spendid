import { describe, expect, test } from "bun:test";

import {
  ACTIVITY_PAGE_SIZE,
  AVATAR_MAX_BYTES,
  BASIS_POINTS_BOUNDS,
  type Bounds,
  BYTES_PER_MIB,
  CATEGORY_NAME_LENGTH,
  CHANGE_ENTITIES,
  CHANGE_OPS,
  CHANGES_PAGE_SIZE,
  CURRENCY_CODE_PATTERN,
  DEFAULT_PAGE_LIMIT,
  DEFAULT_SERVER_LIMITS,
  DESCRIPTION_LENGTH,
  DISPLAY_NAME_LENGTH,
  ERROR_CODES,
  EXPENSE_TITLE_LENGTH,
  EXPENSE_TYPES,
  GROUP_TITLE_LENGTH,
  ICON_MAX_LENGTH,
  IMAGE_MIME_TYPES,
  MAX_AMOUNT_MINOR,
  MAX_MUTATIONS_PER_BATCH,
  MAX_PAGE_LIMIT,
  MEMBER_ROLES,
  MUTATION_RESULT_STATUSES,
  PARTICIPANT_NAME_LENGTH,
  PASSWORD_LENGTH,
  PAYMENT_METHOD_KINDS,
  PAYMENT_METHOD_LABEL_LENGTH,
  PAYMENT_METHOD_VALUE_MAX_LENGTH,
  SERVER_LIMIT_MAXIMUMS,
  type ServerLimits,
  SHARE_WEIGHT_BOUNDS,
  SNAPSHOT_PAGE_SIZE,
  SPLIT_METHODS,
} from "../src";
import {
  openApiOperation,
  openApiOperationResponseDescription,
  openApiParameter,
  openApiProperty,
  openApiSchema,
} from "./exported-document";
import { environmentValues, passwordMinLength, profilePhotoRule } from "./plan";

type SchemaProperty = readonly [schema: string, property: string];

type HttpMethod = "get" | "put" | "patch" | "delete";

type RouteCase = readonly [method: HttpMethod, path: string];

const LIMIT_KEYS: readonly (keyof ServerLimits)[] = [
  "participantsPerGroup",
  "expensesPerGroup",
  "photosPerExpense",
  "photoBytes",
];

const LARGEST_SIGNED_64_BIT = 2n ** 63n - 1n;

function limitsOfOperations(kind: "defaults" | "maximums"): ServerLimits {
  const [participants, expenses] = environmentValues("LIMIT_PARTICIPANTS", kind);
  const [photos, photoMib] = environmentValues("LIMIT_PHOTOS_PER_EXPENSE", kind);

  return {
    participantsPerGroup: participants ?? Number.NaN,
    expensesPerGroup: expenses ?? Number.NaN,
    photosPerExpense: photos ?? Number.NaN,
    photoBytes: (photoMib ?? Number.NaN) * BYTES_PER_MIB,
  };
}

type LengthCase = {
  readonly name: string;
  readonly bounds: Bounds;
  readonly properties: readonly SchemaProperty[];
};

const lengthCases: readonly LengthCase[] = [
  {
    name: "group title",
    bounds: GROUP_TITLE_LENGTH,
    properties: [
      ["GroupCreate", "title"],
      ["Group", "title"],
      ["GroupUpdateMutation", "title"],
    ],
  },
  {
    name: "participant name",
    bounds: PARTICIPANT_NAME_LENGTH,
    properties: [
      ["Participant", "name"],
      ["ParticipantUpsertMutation", "name"],
    ],
  },
  {
    name: "category name",
    bounds: CATEGORY_NAME_LENGTH,
    properties: [
      ["Category", "name"],
      ["CategoryUpsertMutation", "name"],
    ],
  },
  {
    name: "expense title",
    bounds: EXPENSE_TITLE_LENGTH,
    properties: [
      ["ExpenseInput", "title"],
      ["Expense", "title"],
    ],
  },
  {
    name: "display name",
    bounds: DISPLAY_NAME_LENGTH,
    properties: [
      ["User", "displayName"],
      ["UserUpdate", "displayName"],
    ],
  },
];

describe("field lengths match the exported document", () => {
  for (const lengthCase of lengthCases) {
    for (const [schema, property] of lengthCase.properties) {
      test(`${lengthCase.name} matches ${schema}.${property} in the document`, () => {
        const { minLength, maxLength } = openApiProperty(schema, property);

        expect({
          min: minLength,
          max: maxLength,
        }).toEqual({ ...lengthCase.bounds });
      });
    }
  }

  test("description matches the document", () => {
    for (const schema of ["GroupCreate", "Group", "GroupUpdateMutation", "ExpenseInput", "Expense"]) {
      expect(openApiProperty(schema, "description").maxLength).toBe(DESCRIPTION_LENGTH.max);
    }
  });

  test.each(["PaymentMethodInput", "PaymentMethodMasked", "PaymentMethodClear"])(
    "payment method label matches %s.label in the document",
    (schema) => {
      const { minLength, maxLength } = openApiProperty(schema, "label");

      expect({
        min: minLength,
        max: maxLength,
      }).toEqual({ ...PAYMENT_METHOD_LABEL_LENGTH });
    },
  );

  test.each(["PaymentMethodInput", "PaymentMethodClear"])(
    "payment method value matches %s.value in the document",
    (schema) => {
      expect(openApiProperty(schema, "value").maxLength).toBe(PAYMENT_METHOD_VALUE_MAX_LENGTH);
    },
  );

  test("icon matches the document", () => {
    for (const schema of ["GroupCreate", "Group", "GroupUpdateMutation"]) {
      expect(openApiProperty(schema, "icon").maxLength).toBe(ICON_MAX_LENGTH);
    }
  });
});

describe("limits match the plan and the exported document", () => {
  test("default server limits match the LIMIT_* defaults of operations.md", () => {
    expect(DEFAULT_SERVER_LIMITS).toEqual(limitsOfOperations("defaults"));
  });

  test("server limit maximums match the LIMIT_* maximums of operations.md", () => {
    expect(SERVER_LIMIT_MAXIMUMS).toEqual(limitsOfOperations("maximums"));
  });

  test.each(LIMIT_KEYS)("default %s is within its maximum", (key) => {
    expect(DEFAULT_SERVER_LIMITS[key]).toBeLessThanOrEqual(SERVER_LIMIT_MAXIMUMS[key]);
  });

  test("a balance stays within a signed 64-bit integer at the maximum number of expenses", () => {
    const largestBalance = BigInt(SERVER_LIMIT_MAXIMUMS.expensesPerGroup) * BigInt(MAX_AMOUNT_MINOR);

    expect(largestBalance <= LARGEST_SIGNED_64_BIT).toBe(true);
  });

  test("default server limits and the category limit have the keys of ServerInfo.limits", () => {
    const required = openApiProperty("ServerInfo", "limits").required ?? [];

    expect([...Object.keys(DEFAULT_SERVER_LIMITS), "categoriesPerGroup"].toSorted()).toEqual([...required].toSorted());
  });

  test("profile photo size matches the Profile photo rule of functional.md", () => {
    expect(AVATAR_MAX_BYTES).toBe(profilePhotoRule().maxMiB * BYTES_PER_MIB);
  });

  test("password minimum length matches the authentication section of security.md", () => {
    expect(PASSWORD_LENGTH.min).toBe(passwordMinLength());
  });

  test("amount cap matches MinorUnits and PositiveMinorUnits", () => {
    expect(openApiSchema("MinorUnits").maximum).toBe(MAX_AMOUNT_MINOR);
    expect(openApiSchema("PositiveMinorUnits").maximum).toBe(MAX_AMOUNT_MINOR);
  });

  test("PositiveMinorUnits starts at 1 and MinorUnits at 0", () => {
    expect(openApiSchema("PositiveMinorUnits").minimum).toBe(1);
    expect(openApiSchema("MinorUnits").minimum).toBe(0);
  });

  test.each([
    ["ExpenseInput", "amountMinor"],
    ["Expense", "amountMinor"],
    ["Payer", "amountMinor"],
  ] as const)("%s.%s is a strictly positive amount", (schema, property) => {
    expect(openApiProperty(schema, property).$ref).toBe("#/components/schemas/PositiveMinorUnits");
  });

  test.each([
    ["ShareInput", "amountMinor"],
    ["Share", "shareMinor"],
    ["Share", "inputAmountMinor"],
  ] as const)("%s.%s is an amount that can be zero", (schema, property) => {
    expect(openApiProperty(schema, property).$ref).toBe("#/components/schemas/MinorUnits");
  });

  test("an expense input carries a required currency code", () => {
    expect(openApiProperty("ExpenseInput", "currencyCode").$ref).toBe("#/components/schemas/CurrencyCode");
    expect(openApiSchema("ExpenseInput").required).toContain("currencyCode");
  });

  test("share weight bounds match ShareInput.weight", () => {
    const { minimum, maximum } = openApiProperty("ShareInput", "weight");

    expect({
      min: minimum,
      max: maximum,
    }).toEqual({ ...SHARE_WEIGHT_BOUNDS });
  });

  test("basis point bounds match ShareInput and Share", () => {
    for (const schema of ["ShareInput", "Share"]) {
      const { minimum, maximum } = openApiProperty(schema, "basisPoints");

      expect({
        min: minimum,
        max: maximum,
      }).toEqual({ ...BASIS_POINTS_BOUNDS });
    }
  });

  test("mutation batch size matches the mutations route", () => {
    const body = openApiOperation("/groups/{groupId}/mutations", "post").requestBody;
    const schema = body?.content["application/json"]?.schema;

    expect(schema?.properties?.["mutations"]?.maxItems).toBe(MAX_MUTATIONS_PER_BATCH);
  });

  test("changes page size matches the limit of the changes route", () => {
    const limit = openApiParameter("/groups/{groupId}/changes", "get", "limit");

    expect(limit.maximum).toBe(CHANGES_PAGE_SIZE);
    expect(limit.default).toBe(CHANGES_PAGE_SIZE);
  });

  test("activity page size matches the limit of the activity route", () => {
    const limit = openApiParameter("/groups/{groupId}/activity", "get", "limit");

    expect(limit.maximum).toBe(ACTIVITY_PAGE_SIZE);
    expect(limit.default).toBe(ACTIVITY_PAGE_SIZE);
  });

  test("snapshot page size matches the limit of the snapshot route", () => {
    const limit = openApiParameter("/groups/{groupId}/snapshot", "get", "limit");

    expect(limit.maximum).toBe(SNAPSHOT_PAGE_SIZE);
    expect(limit.default).toBe(SNAPSHOT_PAGE_SIZE);
  });

  test.each(["/groups", "/users/me/payment-method-reads"])(
    "page limits match the limit of the cursor-paginated list %s",
    (path) => {
      const limit = openApiParameter(path, "get", "limit");

      expect(limit.maximum).toBe(MAX_PAGE_LIMIT);
      expect(limit.default).toBe(DEFAULT_PAGE_LIMIT);
    },
  );

  test("currency code pattern matches CurrencyCode", () => {
    expect(openApiSchema("CurrencyCode").pattern).toBe(CURRENCY_CODE_PATTERN.source);
  });
});

describe("enumerations match the plan and the exported document", () => {
  test("member roles match GroupRole, the type of Group.role", () => {
    expect(openApiProperty("Group", "role").$ref).toBe("#/components/schemas/GroupRole");
    expect(openApiSchema("GroupRole").enum).toEqual([...MEMBER_ROLES]);
  });

  test("image MIME types match Media.mime and the profile photo formats", () => {
    expect(openApiProperty("Media", "mime").enum).toEqual([...IMAGE_MIME_TYPES]);
    expect(profilePhotoRule().formats.map((format) => `image/${format}`)).toEqual([...IMAGE_MIME_TYPES]);
  });

  test("expense types match ExpenseInput.type", () => {
    expect(openApiProperty("ExpenseInput", "type").enum).toEqual([...EXPENSE_TYPES]);
  });

  test("split methods match ExpenseInput.splitMethod", () => {
    expect(openApiProperty("ExpenseInput", "splitMethod").enum).toEqual([...SPLIT_METHODS]);
  });

  test("change entities and operations match Change", () => {
    expect(openApiProperty("Change", "entity").enum).toEqual([...CHANGE_ENTITIES]);
    expect(openApiProperty("Change", "op").enum).toEqual([...CHANGE_OPS]);
  });

  test("payment method kinds match the payment method schemas", () => {
    for (const schema of ["PaymentMethodInput", "PaymentMethodMasked", "PaymentMethodClear"]) {
      expect(openApiProperty(schema, "kind").enum).toEqual([...PAYMENT_METHOD_KINDS]);
    }
  });

  test("mutation result statuses match MutationResult.status", () => {
    expect(openApiProperty("MutationResult", "status").enum).toEqual([...MUTATION_RESULT_STATUSES]);
  });
});

describe("error codes match the exported document", () => {
  const errorCodeDescription = openApiSchema("ErrorCode").description ?? "";
  const contracts = Object.entries(ERROR_CODES);

  test("ERROR_CODES lists the codes of the ErrorCode enum", () => {
    expect(Object.keys(ERROR_CODES).toSorted()).toEqual([...(openApiSchema("ErrorCode").enum ?? [])].toSorted());
  });

  test.each(contracts)("%s is carried by an HTTP error, a mutation result or both", (_code, contract) => {
    expect([contract.httpStatus, contract.mutationStatus].filter((status) => status !== null).length).toBeGreaterThan(
      0,
    );
  });

  test.each(contracts)("%s appears in ErrorCode with each of its HTTP and mutation statuses", (code, contract) => {
    for (const status of [contract.httpStatus, contract.mutationStatus]) {
      if (status !== null) {
        expect(errorCodeDescription).toContain(`${code} (${status})`);
      }
    }
  });

  test("limit_reached is carried by a rejected mutation result and by HTTP 409", () => {
    expect(ERROR_CODES.limit_reached).toEqual({
      httpStatus: 409,
      mutationStatus: "rejected",
    });
  });

  test("name_taken is carried by a rejected mutation result and by HTTP 409", () => {
    expect(ERROR_CODES.name_taken).toEqual({
      httpStatus: 409,
      mutationStatus: "rejected",
    });
  });

  test("the mutation statuses of ERROR_CODES are statuses of MutationResult", () => {
    const mutationStatuses = contracts.flatMap(([, contract]) => contract.mutationStatus ?? []);

    expect(openApiProperty("MutationResult", "status").enum).toEqual(expect.arrayContaining(mutationStatuses));
  });

  test("MutationResult carries the detail of an invalid mutation", () => {
    expect(openApiProperty("MutationResult", "detail").description).toContain("invalid_mutation");
  });

  test("client_too_old is carried by HTTP 426 and group_deleted by HTTP 410", () => {
    expect(ERROR_CODES.client_too_old.httpStatus).toBe(426);
    expect(ERROR_CODES.group_deleted.httpStatus).toBe(410);
  });

  test.each([
    ["/groups/{groupId}/mutations", "post", "client_too_old"],
    ["/groups/{groupId}", "get", "group_deleted"],
    ["/invitations/{token}/join", "post", "participant_taken"],
    ["/invitations/{token}/join", "post", "already_member"],
    ["/invitations/{token}/join", "post", "name_taken"],
    ["/invitations/{token}/join", "post", "limit_reached"],
    ["/invitations/{token}/join", "post", "rate_limited"],
    ["/groups/{groupId}/expenses/{expenseId}/attachments", "post", "limit_reached"],
    ["/groups/{groupId}/expenses/{expenseId}/attachments", "post", "payload_too_large"],
  ] as const)("the response of %s %s names the code %s", (path, method, code) => {
    const status = String(ERROR_CODES[code].httpStatus);

    expect(openApiOperationResponseDescription(path, method, status)).toContain(`code ${code}`);
  });
});

describe("routes outside the group log are declared in the exported document", () => {
  const routes: readonly RouteCase[] = [
    ["put", "/groups/{groupId}/archive"],
    ["delete", "/groups/{groupId}/archive"],
    ["patch", "/users/me"],
    ["put", "/users/me/avatar"],
    ["delete", "/users/me/avatar"],
    ["get", "/users/me/payment-method-reads"],
  ];

  test.each(routes)("%s %s exists", (method, path) => {
    expect(openApiOperation(path, method).responses).toBeDefined();
  });
});
