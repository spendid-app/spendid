import { errorBodySchema } from "../../src/models/error";

/**
 * Reads the code of an error body.
 *
 * @param response - Response whose body is an error body.
 * @returns The code of the error.
 */
export async function errorCode(response: Response): Promise<string> {
  return errorBodySchema.parse(await response.json()).code;
}
