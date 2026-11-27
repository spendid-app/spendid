/** Sums integers exactly, whatever their size: `0n` for an empty list. */
export function sumBigInts(values: readonly bigint[]): bigint {
  let sum = 0n;

  for (const value of values) {
    sum += value;
  }

  return sum;
}
