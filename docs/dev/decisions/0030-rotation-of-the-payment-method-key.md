# 0030. Rotation of the payment method key

- Status: accepted
- Date: 2026-12-02
- Issue: #38

## Context

[Security](../plan/security.md#payment-methods-iban-phone-paypal-link) encrypts payment methods with AES-256-GCM, under a key derived by HKDF from `SECRET_KEY` with a context of its own, and stores a `key_version` with each value so that the key can rotate; [supply chain and secrets](../plan/security.md#supply-chain-and-secrets) asks for a documented re-encryption command. The plan does not say how the server reads the values of the old key while it writes with the new one, nor which variable gives it the old secret, and [operations](../plan/operations.md#environment-variables) lists no such variable.

Rejected options:

- Deriving each version from the same `SECRET_KEY`, the version number in the HKDF context: no new variable, but a rotation then protects nothing when `SECRET_KEY` leaks, which is the reason to rotate.
- A secret of its own for the payment methods: the plan derives their key from `SECRET_KEY`, and an instance would have one more secret to keep apart from its backups.
- Inferring the current version from the database (the largest `key_version`): a restart in the middle of a rotation would read the versions wrongly.

## Decision

Two optional variables join `SECRET_KEY`:

| Variable              | Default | Rule                                                                                                                                                                                          |
| --------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SECRET_KEY_VERSION`  | `1`     | Integer from 1 to 32,767 (the largest `smallint`): the `key_version` written with `SECRET_KEY`                                                                                                |
| `SECRET_KEY_PREVIOUS` | none    | At least 32 bytes, other than `SECRET_KEY`, only with a `SECRET_KEY_VERSION` of 2 or more: the secret of the version before, read only to decrypt; can be given as `SECRET_KEY_PREVIOUS_FILE` |

The key of a version is HKDF-SHA256 of its secret, with an empty salt and the context `spendid/payment-methods/aes-256-gcm`, 32 bytes. Each value is stored as the random 96-bit nonce, the ciphertext and the 128-bit tag, and authenticated with the identifiers of its account and of its payment method, so that a ciphertext copied to another row no longer decrypts.

A rotation takes three steps: set `SECRET_KEY_PREVIOUS` to the current secret, `SECRET_KEY` to a new one and raise `SECRET_KEY_VERSION` by one, then restart; run `bun src/reencrypt-payment-methods.ts` in `packages/server` (in the image, from the folder of the Compose file, `docker compose --file compose.minimal.yaml exec spendid bun src/reencrypt-payment-methods.ts`), which re-encrypts every value of another version with the current key and checks that those of the current version decrypt, by batches of 100, one transaction per batch; a value it cannot read is left as it is, logged with the identifier of its payment method and its cause, and makes it exit with code 1; finally remove `SECRET_KEY_PREVIOUS` and restart.

## Consequences

- One rotation at a time: the server reads the current version and the one before, so the re-encryption must finish before the next rotation starts.
- Changing `SECRET_KEY` also signs every session out, since better-auth signs with it: every device signs in again after a rotation.
- Removing `SECRET_KEY_PREVIOUS` before the command ran leaves the values of the old version unreadable: until the secret is given back, their owner sees them flagged unreadable and a debtor does not get them, each such read logging an error. The command names them, and a backup made before the rotation needs the old secret too.
- A `SECRET_KEY` replaced without a new `SECRET_KEY_VERSION` leaves every value unreadable, which the command reports: it checks the values of the current version too.
- The procedure is documented on the configuration page of the site and in [operations](../plan/operations.md#rotating-secret_key).
