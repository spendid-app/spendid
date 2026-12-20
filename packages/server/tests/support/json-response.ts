/** Returns the JSON body of a response with the expected status, and throws with the body of any other response. */
export async function jsonOf(response: Response, status: number): Promise<unknown> {
  if (response.status !== status) {
    throw new Error(`The request answered ${response.status} instead of ${status}: ${await response.text()}.`);
  }

  return response.json();
}
