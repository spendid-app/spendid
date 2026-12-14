// First, so that the settings of zod apply to every schema the next modules build.
export { zodSettings } from "./zod-settings";
export * from "./generated";
export * from "./generated/@pinia/colada.gen";
export { client } from "./generated/client.gen";
export { createClient, createConfig } from "./generated/client";
export type { Client, Config } from "./generated/client";
export * as schemas from "./generated/zod.gen";
