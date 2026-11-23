/**
 * Logs an unexpected error on the standard error output, with its stack when there is one.
 *
 * @param message - Full sentence describing where the error happened.
 * @param error - The error that was caught.
 */
export function logError(message: string, error: unknown): void {
  const details = error instanceof Error ? (error.stack ?? `${error.name}: ${error.message}`) : String(error);

  process.stderr.write(`${message}\n${details}\n`);
}
