import { z } from "@hono/zod-openapi";

/** Data of a `group-changed` event: the group and the log number it reached, a hint to synchronize it. */
export const groupChangedSchema = z.object({
  groupId: z.uuid(),
  seq: z.number().int().positive(),
});

/** Data of a `group-changed` event. */
export type GroupChanged = z.infer<typeof groupChangedSchema>;
