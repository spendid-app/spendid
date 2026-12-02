# 0031. Unreadable payment methods are flagged

- Status: accepted
- Date: 2026-12-02
- Issue: #38

## Context

A stored payment method value may no longer decrypt: it was altered, or its key version has no secret, as when `SECRET_KEY_PREVIOUS` is removed before the re-encryption ran. The list of the owner must still answer, so that the owner can delete the entry, and the client must be able to say why that entry shows nothing. `PaymentMethodMasked` of the contract ([openapi.yaml](../plan/openapi.yaml)) held only `id`, `kind`, `label` and `maskedValue`, and the plan does not say what to do with such a value.

Rejected options:

- A reserved `maskedValue`, `•••`, documented as meaning unreadable: no schema change, but every client would compare a text made for display.
- A `null` `maskedValue`: it changes the type of a field that every client displays.
- Leaving the entry out of the list: the owner could neither see it nor delete it.

## Decision

`PaymentMethodMasked` has a required boolean `unreadable`. It is `false` for every readable entry. For one whose value cannot be read it is `true`, and `maskedValue` is `•••`. The read of a debtor leaves such an entry out: a value is authenticated as it is decrypted, so what remains is exactly what was stored.

## Consequences

- A client shows an unreadable entry as such and offers to delete it, without knowing any special value.
- The Dart client is regenerated with the new field.
- The server logs each failure with the identifier of the payment method, never with a value.
