# 0046. A route changes a payment method

- Status: accepted
- Date: 2026-12-08
- Issue: #210

## Context

The [screens of the plan](../plan/functional.md) let the owner add, edit and delete payment methods, and the [wireframes](../plan/wireframes/account.html) show the edit, but the API only adds and deletes. The owner never reads a value back: their list masks it, and only a debtor gets it in clear ([security](../plan/security.md#payment-methods-iban-phone-paypal-link)). A value that no longer decrypts is only flagged (ADR 0031). The access log records the reader, the group and the time of a read, never which payment methods were answered nor their values.

Rejected options:

- Deleting and adding again, as a client could do today: the identifier and the place in the list change, and an account at the limit of its payment methods must delete before it can add.
- A `PUT` that replaces the whole payment method: renaming it would mean typing its value again, from somewhere else than spendid.
- A kind fixed at creation: the value would be checked against a stored kind rather than by the schema of the request, for no gain, since nothing refers to a payment method by its kind.
- Telling in the access log which reads saw a former value, with the time of each change or the former values: it needs a change of the schema, and keeping a replaced value keeps what its owner wanted gone.

## Decision

- `PATCH /v1/users/me/payment-methods/{paymentMethodId}` takes a new `label`, a new `value` with its `kind`, or both, and answers the payment method masked. `kind` and `value` go together, and a request that changes nothing is invalid.
- A new value is normalized and checked as on the addition, then encrypted with the current key, bound to the same identifier. A new label alone leaves the stored value and its key version as they are.
- The payment method keeps its identifier and its place in the list. Another account's identifier answers 404 `not_found`, like an unknown one.
- The access log is left as it is. A read answered the payment methods as they were at its time: after a change, its reader may still hold the former value, and the log neither keeps that value nor says that it changed since.
- The re-encryption command writes a value only over the one it read, so that it never undoes a change made while it runs.

## Consequences

- The owner can repair a payment method whose value cannot be read by giving it a value again, besides deleting it, which ADR 0031 offered alone.
- An owner who changes a payment method after a doubtful read cannot rely on the log to tell what was seen: it was what the account held at the time of the read.
- Another write of a stored value outside this route must also be conditional on what it read.
- Payment methods are not synchronized: another device of the owner shows the change when it reads the list again.
