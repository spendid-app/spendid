declare const uuidBrand: unique symbol;

/**
 * UUIDv7 identifier, in lowercase, created by the client for everything created in a group.
 *
 * Nominal type: a plain `string` is not a `Uuid` until it has been validated.
 */
export type Uuid = string & { readonly [uuidBrand]: true };
