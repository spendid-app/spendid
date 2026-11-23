/** Inclusive range of allowed values: a length in characters or an integer input. */
export type Bounds = {
  /** Smallest allowed value, inclusive. */
  readonly min: number;
  /** Largest allowed value, inclusive. */
  readonly max: number;
};
