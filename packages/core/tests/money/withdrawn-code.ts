import { WITHDRAWN_CURRENCY_EXPONENTS } from "../../src/money/currencies";

/** Made-up code of a withdrawn currency: the list of the withdrawn codes starts empty. */
export const WITHDRAWN_CODE = "ZZW";

/** Unlike the usual 2, so that a lost exponent shows. */
export const WITHDRAWN_CODE_EXPONENT = 3;

/**
 * Lists {@link WITHDRAWN_CODE} as withdrawn, for every user of the table in this process.
 *
 * @returns Takes the code off the list again.
 */
export function withdrawMadeUpCode(): () => void {
  const withdrawn: ReadonlyMap<string, number> = WITHDRAWN_CURRENCY_EXPONENTS;

  if (!(withdrawn instanceof Map)) {
    throw new Error("The list of the withdrawn currencies is not a map.");
  }

  withdrawn.set(WITHDRAWN_CODE, WITHDRAWN_CODE_EXPONENT);

  return () => {
    withdrawn.delete(WITHDRAWN_CODE);
  };
}
