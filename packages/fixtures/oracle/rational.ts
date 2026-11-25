/** An exact fraction in lowest terms, with a strictly positive denominator. */
export type Rational = {
  readonly numerator: bigint;
  readonly denominator: bigint;
};

function absolute(value: bigint): bigint {
  return value < 0n ? -value : value;
}

function greatestCommonDivisor(a: bigint, b: bigint): bigint {
  let x = absolute(a);
  let y = absolute(b);

  while (y !== 0n) {
    [x, y] = [y, x % y];
  }

  return x;
}

/**
 * Builds the fraction `numerator / denominator` in lowest terms.
 *
 * @throws {RangeError} If the denominator is zero.
 */
export function rational(numerator: bigint, denominator: bigint): Rational {
  if (denominator === 0n) {
    throw new RangeError("A fraction cannot have a zero denominator.");
  }

  const sign = denominator < 0n ? -1n : 1n;
  const divisor = greatestCommonDivisor(numerator, denominator);

  return {
    numerator: (sign * numerator) / divisor,
    denominator: (sign * denominator) / divisor,
  };
}

/** Returns the fraction of an integer. */
export function integer(value: bigint): Rational {
  return rational(value, 1n);
}

/** Returns the largest integer that is not greater than the fraction, for negative fractions too. */
export function floor(value: Rational): bigint {
  const truncated = value.numerator / value.denominator;

  return value.numerator < 0n && truncated * value.denominator !== value.numerator ? truncated - 1n : truncated;
}

/** Returns the exact difference `a − b`. */
export function subtract(a: Rational, b: Rational): Rational {
  return rational(a.numerator * b.denominator - b.numerator * a.denominator, a.denominator * b.denominator);
}

/** Compares two fractions: negative if `a < b`, zero if they are equal, positive if `a > b`. */
export function compareRationals(a: Rational, b: Rational): number {
  const difference = a.numerator * b.denominator - b.numerator * a.denominator;

  return difference === 0n ? 0 : difference < 0n ? -1 : 1;
}
