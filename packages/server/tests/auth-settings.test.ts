import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { authSettings } from "../src/auth/settings";
import { recordingMailer } from "./accounts";
import { UNKNOWN_CLIENT_IP, clientIp } from "../src/utils/client-ip";
import { readVars } from "../src/utils/vars";
import { SECRET_KEY, withRequiredVars } from "./required-vars";

describe("authSettings", () => {
  test("allows the origin of BASE_URL and those of WEB_URLS, each once", () => {
    const vars = readVars(
      withRequiredVars({
        BASE_URL: "https://spendid.example.com/",
        WEB_URLS: "https://app.example.com/home, https://spendid.example.com",
      }),
    );

    expect(authSettings(vars, undefined).allowedOrigins).toEqual([
      "https://spendid.example.com",
      "https://app.example.com",
    ]);
  });

  test("reads the registration policy, with the invitation code in invite mode", () => {
    const open = readVars(withRequiredVars({}));
    const closed = readVars(withRequiredVars({ REGISTRATION: "closed" }));
    const invite = readVars(
      withRequiredVars({
        REGISTRATION: "invite",
        INVITE_CODE: "welcome",
      }),
    );

    expect([open, closed, invite].map((vars) => authSettings(vars, undefined).registration)).toEqual([
      { mode: "open" },
      { mode: "closed" },
      {
        mode: "invite",
        inviteCode: "welcome",
      },
    ]);
  });

  test("keeps the secret, the proxy setting and the mailer", () => {
    const mailer = recordingMailer();
    const settings = authSettings(readVars(withRequiredVars({ TRUST_PROXY: "true" })), mailer);

    expect(settings).toMatchObject({
      baseUrl: "https://spendid.example.com",
      secret: SECRET_KEY,
      trustProxy: true,
    });
    expect(settings.mailer).toBe(mailer);
  });
});

async function readIp(trustProxy: boolean, forwardedFor?: string): Promise<string> {
  const app = new Hono().get("/", (c) => c.text(clientIp(c, trustProxy)));
  const response = await app.request("/", {
    headers: forwardedFor === undefined ? {} : { "x-forwarded-for": forwardedFor },
  });

  return await response.text();
}

describe("clientIp", () => {
  test("behind a trusted proxy, reads the last address of X-Forwarded-For, which the proxy added", async () => {
    expect(await readIp(true, "203.0.113.9, 198.51.100.4")).toBe("198.51.100.4");
  });

  test("ignores X-Forwarded-For when the proxy is not trusted", async () => {
    expect(await readIp(false, "203.0.113.9")).toBe(UNKNOWN_CLIENT_IP);
  });

  test("answers the unknown address for a request that came through no connection", async () => {
    expect(await readIp(true)).toBe(UNKNOWN_CLIENT_IP);
  });
});
