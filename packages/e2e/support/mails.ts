import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "playwright/test";
import { TIMEOUTS_MS } from "./config";
import { readStack } from "./stack";

const LINK = /https?:\/\/\S+/u;

/** Undoes the quoted-printable encoding, which cuts the long lines and escapes the equals signs. */
function decodeBody(message: string): string {
  return message
    .replaceAll(/=\n/gu, "")
    .replaceAll(/=([0-9A-F]{2})/gu, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)));
}

/**
 * Reads the e-mails that the servers sent to an address, oldest first.
 *
 * @param address - Address of the recipient.
 */
export async function mailsTo(address: string): Promise<string[]> {
  const { mailFolder } = readStack();
  const files = await readdir(mailFolder);
  const messages = await Promise.all(
    files.toSorted().map(async (file) => await readFile(join(mailFolder, file), "utf8")),
  );

  return messages.filter((message) => message.includes(`To: ${address}`)).map(decodeBody);
}

/**
 * Waits for an e-mail and reads the link it holds.
 *
 * @param address - Address of the recipient.
 * @param index - Rank of the e-mail among those of the address, from 0.
 * @returns The link of the e-mail.
 */
export async function linkMailedTo(address: string, index = 0): Promise<string> {
  await expect.poll(async () => (await mailsTo(address)).length, { timeout: TIMEOUTS_MS.mail }).toBeGreaterThan(index);

  const messages = await mailsTo(address);
  const link = LINK.exec(messages[index] ?? "")?.[0];

  if (link === undefined) {
    throw new Error("The e-mail holds no link.");
  }

  return link;
}
