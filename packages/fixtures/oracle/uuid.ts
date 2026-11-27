const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

const UUID_BYTE_LENGTH = 16;

const HEX_RADIX = 16;

const HEX_DIGITS_PER_BYTE = 2;

/** Tells whether an identifier is a UUID in lowercase canonical form. */
export function isCanonicalUuid(id: string): boolean {
  return CANONICAL_UUID.test(id);
}

/**
 * Returns the 16 bytes of a UUID.
 *
 * @throws {RangeError} If the identifier is not in lowercase canonical form.
 */
export function uuidBytes(id: string): Uint8Array {
  if (!isCanonicalUuid(id)) {
    throw new RangeError(`The identifier "${id}" is not a UUID in lowercase canonical form.`);
  }

  const hex = id.replaceAll("-", "");

  return Uint8Array.from({ length: UUID_BYTE_LENGTH }, (_, index) =>
    Number.parseInt(hex.slice(HEX_DIGITS_PER_BYTE * index, HEX_DIGITS_PER_BYTE * (index + 1)), HEX_RADIX),
  );
}

/** Compares two UUIDs byte by byte: negative if `a` comes first, zero if they are equal, positive otherwise. */
export function compareUuids(a: string, b: string): number {
  const left = uuidBytes(a);
  const right = uuidBytes(b);

  for (let index = 0; index < UUID_BYTE_LENGTH; index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);

    if (difference !== 0) {
      return difference;
    }
  }

  return 0;
}
