import { z } from "@hono/zod-openapi";
import {
  DISPLAY_NAME_LENGTH,
  GROUP_TITLE_LENGTH,
  PAYMENT_METHOD_KINDS,
  PAYMENT_METHOD_LABEL_LENGTH,
  PAYMENT_METHOD_VALUE_MAX_LENGTH,
} from "@spendid/shared";
import type { PaymentMethodKind } from "@spendid/shared";
import type { Kysely } from "kysely";
import type { Database } from "../db/schema";
import type { PaymentMethodKeyRing } from "../utils/payment-method-cipher";
import { normalizePaymentValue, paymentValueProblem } from "./payment-method-values";

/** Where the payment methods live and the keys of their values. */
export type PaymentMethodStore = {
  readonly db: Kysely<Database>;
  readonly keys: PaymentMethodKeyRing;
};

const kindSchema = z.enum(PAYMENT_METHOD_KINDS);

const labelSchema = z.string().min(PAYMENT_METHOD_LABEL_LENGTH.min).max(PAYMENT_METHOD_LABEL_LENGTH.max);

const labelInputSchema = z
  .string()
  .trim()
  .min(PAYMENT_METHOD_LABEL_LENGTH.min, `The label must have at least ${PAYMENT_METHOD_LABEL_LENGTH.min} character.`)
  .max(PAYMENT_METHOD_LABEL_LENGTH.max, `The label must have at most ${PAYMENT_METHOD_LABEL_LENGTH.max} characters.`);

const valueSchema = z.string().max(PAYMENT_METHOD_VALUE_MAX_LENGTH);

const valueInputSchema = z
  .string()
  .max(PAYMENT_METHOD_VALUE_MAX_LENGTH, `The value must have at most ${PAYMENT_METHOD_VALUE_MAX_LENGTH} characters.`);

/** Kind and value of a payment method, checked together since the rule of the value depends on the kind. */
type KindAndValue = {
  readonly kind: PaymentMethodKind;
  readonly value: string;
};

function withNormalizedValue<Input extends KindAndValue>(input: Input): Input {
  return {
    ...input,
    value: normalizePaymentValue(input.kind, input.value),
  };
}

function checkValueOfKind(input: KindAndValue, context: z.RefinementCtx): void {
  // A value already refused, as one longer than the schema allows, is not checked against its kind as well.
  if (context.issues.some((issue) => issue.path?.[0] === "value")) {
    return;
  }

  const problem = paymentValueProblem(input.kind, input.value);

  if (problem !== undefined) {
    context.addIssue({
      code: "custom",
      path: ["value"],
      message: problem,
    });
  }
}

/** Change of a payment method as sent: a new label, a new value with its kind, or both. */
type SentUpdate = {
  readonly label?: string | undefined;
  readonly kind?: PaymentMethodKind | undefined;
  readonly value?: string | undefined;
};

function withNormalizedNewValue<Update extends SentUpdate>(update: Update): Update {
  const { kind, value } = update;

  return kind === undefined || value === undefined
    ? update
    : {
        ...update,
        value: normalizePaymentValue(kind, value),
      };
}

function checkUpdate({ label, kind, value }: SentUpdate, context: z.RefinementCtx): void {
  if (kind !== undefined && value !== undefined) {
    checkValueOfKind(
      {
        kind,
        value,
      },
      context,
    );
  } else if (kind !== undefined || value !== undefined) {
    context.addIssue({
      code: "custom",
      path: [kind === undefined ? "kind" : "value"],
      message: "The kind and the value of a payment method are changed together.",
    });
  } else if (label === undefined) {
    context.addIssue({
      code: "custom",
      message: "The update must change the label or the value.",
    });
  }
}

/** Path of a route of one payment method of the signed-in account. */
export const paymentMethodParamsSchema = z.object({ paymentMethodId: z.uuid() });

/** Path of the read of the payment methods of the account linked to a participant. */
export const participantPaymentMethodsParamsSchema = z.object({
  groupId: z.uuid(),
  participantId: z.uuid(),
});

/**
 * Payment method to add to the signed-in account.
 *
 * The value is normalized (an IBAN without spaces and in capitals, a phone number without spaces), then checked
 * against the rule of its kind; an error never repeats it.
 */
export const paymentMethodInputSchema = z
  .object({
    kind: kindSchema,
    label: labelInputSchema,
    value: valueInputSchema,
  })
  .overwrite(withNormalizedValue)
  .superRefine(checkValueOfKind)
  .openapi("PaymentMethodInput");

/** Payment method to add to the signed-in account, its value normalized and valid for its kind. */
export type PaymentMethodInput = z.infer<typeof paymentMethodInputSchema>;

/**
 * Change of a payment method of the signed-in account: its label, its value with its kind, or both.
 *
 * The owner never reads a value back, so what is left out stays as it is. A new value is normalized and checked as on
 * the addition.
 */
export const paymentMethodUpdateSchema = z
  .object({
    kind: kindSchema.optional(),
    label: labelInputSchema.optional(),
    value: valueInputSchema.optional(),
  })
  .overwrite(withNormalizedNewValue)
  .superRefine(checkUpdate)
  .openapi("PaymentMethodUpdate");

/** Change of a payment method, its new value normalized and valid for its kind. */
export type PaymentMethodUpdate = z.infer<typeof paymentMethodUpdateSchema>;

/** Payment method of the signed-in account, as its owner lists it: the value masked. */
export const paymentMethodMaskedSchema = z
  .object({
    id: z.uuid(),
    kind: kindSchema,
    label: labelSchema,
    /** Enough of the value for its owner to recognize it, never all of it; `•••` when nothing of it can be shown. */
    maskedValue: z.string(),
    /** Whether the stored value cannot be read, so that its owner gives it a new value or deletes it. */
    unreadable: z.boolean(),
  })
  .openapi("PaymentMethodMasked");

/** Payment method of the signed-in account, as its owner lists it: the value masked. */
export type PaymentMethodMasked = z.infer<typeof paymentMethodMaskedSchema>;

/** Payment methods of the signed-in account, in the order they were added. */
export const paymentMethodMaskedListSchema = z.array(paymentMethodMaskedSchema);

/** Payment method of another account, in clear, as the member who owes that account reads it. */
const paymentMethodClearSchema = z
  .object({
    kind: kindSchema,
    label: labelSchema,
    value: valueSchema,
  })
  .openapi("PaymentMethodClear");

/** Payment method of another account, in clear, as the member who owes that account reads it. */
export type PaymentMethodClear = z.infer<typeof paymentMethodClearSchema>;

/** Payment methods of the account linked to a participant, in the order their owner added them. */
export const paymentMethodClearListSchema = z.array(paymentMethodClearSchema);

/** One read of the payment methods of the signed-in account by another account. */
const paymentMethodReadSchema = z
  .object({
    id: z.uuid(),
    /** Account that read them; `null` once that account is deleted. */
    readerUserId: z.uuid().nullable(),
    readerDisplayName: z.string().min(DISPLAY_NAME_LENGTH.min).max(DISPLAY_NAME_LENGTH.max).nullable(),
    /** Group through which they were read; `null` once that group is purged. */
    groupId: z.uuid().nullable(),
    groupTitle: z.string().min(GROUP_TITLE_LENGTH.min).max(GROUP_TITLE_LENGTH.max).nullable(),
    readAt: z.iso.datetime(),
  })
  .openapi("PaymentMethodRead");

/** One read of the payment methods of the signed-in account by another account. */
export type PaymentMethodRead = z.infer<typeof paymentMethodReadSchema>;

/** One page of the reads of the payment methods of the signed-in account, newest first. */
export const paymentMethodReadPageSchema = z
  .object({
    items: z.array(paymentMethodReadSchema),
    /** Cursor of the next page, `null` on the last one. */
    nextCursor: z.string().nullable(),
  })
  .openapi("PaymentMethodReadPage");

/** One page of the reads of the payment methods of the signed-in account, newest first. */
export type PaymentMethodReadPage = z.infer<typeof paymentMethodReadPageSchema>;
