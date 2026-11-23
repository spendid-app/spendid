declare const uuidBrand: unique symbol;

/**
 * UUIDv7 identifier, in lowercase, created by the client for everything created in a group.
 *
 * See `docs/dev/plan/README.md` and `Uuid` in `docs/dev/plan/openapi.yaml`. Nominal type: a plain `string` is not a
 * `Uuid` until it has been validated.
 */
export type Uuid = string & { readonly [uuidBrand]: true };
