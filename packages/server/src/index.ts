import { createApp } from "./app";
import { readVars } from "./utils/vars";

const { PORT } = readVars();

Bun.serve({
  port: PORT,
  fetch: createApp().fetch,
});
// path filter probe
