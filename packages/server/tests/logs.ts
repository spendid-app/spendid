import { resetSync } from "@logtape/logtape";
import type { LogLevel } from "@logtape/logtape";
import { z } from "zod";
import { configureLogging } from "../src/utils/logger";
import type { LogFormat } from "../src/utils/logger";

const logLineSchema = z.object({
  level: z.string(),
  message: z.string(),
  properties: z.record(z.string(), z.unknown()),
});

type LogLine = z.infer<typeof logLineSchema>;

/** Lines written since the capture started, raw and parsed. */
export type CapturedLogs = {
  readonly lines: readonly string[];
  readonly parsed: () => LogLine[];
};

/**
 * Sends the logs of the server to memory instead of the standard output, until {@link stopCapturingLogs}.
 *
 * @param level - Lowest level captured; every level by default.
 * @param format - Layout of the captured lines; JSON lines by default, which `parsed` reads.
 * @returns The captured lines, which grow as the server logs.
 */
export function captureLogs(level: LogLevel = "trace", format: LogFormat = "json"): CapturedLogs {
  const lines: string[] = [];

  configureLogging(
    level,
    function keepLine(line: string): void {
      lines.push(line);
    },
    format,
  );

  return {
    lines,
    parsed: (): LogLine[] => lines.map((line) => logLineSchema.parse(JSON.parse(line))),
  };
}

/** Drops the logs again, as before any configuration. */
export function stopCapturingLogs(): void {
  resetSync();
}
