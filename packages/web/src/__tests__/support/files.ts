import { Blob as NodeBlob, File as NodeFile } from "node:buffer";
import { afterEach, beforeEach, vi } from "vitest";

/** A form body, which Node reads into a form of its own class. */
const FORM_RESPONSE: ResponseInit = { headers: { "content-type": "application/x-www-form-urlencoded" } };

/**
 * Gives the tests of the calling block the files and the forms of Node, which its requests can send.
 *
 * Vitest turns those of jsdom into those of Node when a request is built, which fails with the current jsdom.
 */
export function useNodeFiles(): void {
  beforeEach(async () => {
    const form = await new Response("", FORM_RESPONSE).formData();

    vi.stubGlobal("Blob", NodeBlob);
    vi.stubGlobal("File", NodeFile);
    vi.stubGlobal("FormData", form.constructor);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
}
