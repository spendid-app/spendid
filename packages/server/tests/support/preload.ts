import { afterAll } from "bun:test";
import { removeTemporaryFolders } from "./temporary-folders";

// Bun calls no exit hook of the process under `bun test`: a hook of the preload runs once, after the last file.
afterAll(removeTemporaryFolders);
