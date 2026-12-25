import { createHmac } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "playwright/test";
import { z } from "zod";
import { TIMEOUTS_MS } from "./config";
import { readStack } from "./stack";
import type { ServerName } from "./stack";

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

/**
 * Makes a confirmation link one that expired, as hours without opening the e-mail would.
 *
 * @param link - Link that the server sent.
 * @param serverName - Server that sent it, whose key signs the token.
 * @returns The same link, whose token expired a minute ago.
 */
export function expiredLinkOf(link: string, serverName: ServerName): string {
  const url = new URL(link);
  const [header = "", payload = ""] = (url.searchParams.get("token") ?? "").split(".");
  const claims = z.looseObject({}).parse(JSON.parse(Buffer.from(payload, "base64url").toString()));
  const expired = { ...claims, exp: Math.floor(Date.now() / 1000) - 60 };
  const signed = `${header}.${Buffer.from(JSON.stringify(expired)).toString("base64url")}`;
  const signature = createHmac("sha256", readStack().servers[serverName].secretKey).update(signed).digest("base64url");

  url.searchParams.set("token", `${signed}.${signature}`);

  return url.href;
}
