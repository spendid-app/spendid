/** Whether a request succeeded; its failure was already reported by the error handler of every mutation. */
export async function succeeded(request: Promise<unknown>): Promise<boolean> {
  try {
    await request;

    return true;
  } catch {
    return false;
  }
}
