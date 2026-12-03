import { defineConfig } from "@hey-api/openapi-ts";
import { GENERATED_PATH, generationConfig } from "./generation";

export default defineConfig(generationConfig(GENERATED_PATH));
