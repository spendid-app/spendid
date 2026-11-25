import { describe, expect, test } from "bun:test";
import { buildWebPushRequest, generateVapidKeys } from "../../src/push/webpush";
import { rejectionOf } from "../rejection";
import {
  MAX_VAPID_TOKEN_LIFETIME,
  TEST_VAPID_SUBJECT,
  createTestSubscription,
  decryptPushBody,
  fromBase64Url,
  verifyVapidToken,
} from "./receiver";

const ENDPOINT = "https://push.example.invalid/send/subscription-id";
const PAYLOAD = "An expense was added to the group.";

describe("web-push under Bun", () => {
  test("generates a P-256 key pair in the VAPID format", () => {
    const keys = generateVapidKeys();

    expect(fromBase64Url(keys.publicKey)).toHaveLength(65);
    expect(fromBase64Url(keys.publicKey)[0]).toBe(4);
    expect(fromBase64Url(keys.privateKey)).toHaveLength(32);
  });

  test("signs the request with a VAPID token that the public key verifies", async () => {
    const keys = generateVapidKeys();
    const subscription = await createTestSubscription(ENDPOINT);
    const request = buildWebPushRequest(subscription, PAYLOAD, {
      ...keys,
      subject: TEST_VAPID_SUBJECT,
    });
    const match = /^vapid t=([^,]+), k=(.+)$/.exec(String(request.headers["Authorization"]));

    expect(request.method).toBe("POST");
    expect(request.endpoint).toBe(ENDPOINT);
    expect(match?.[2]).toBe(keys.publicKey);

    const claims = await verifyVapidToken(match?.[1] ?? "", keys.publicKey);
    const now = Date.now() / 1000;

    expect(claims.aud).toBe(new URL(ENDPOINT).origin);
    expect(claims.sub).toBe(TEST_VAPID_SUBJECT);
    expect(claims.exp).toBeGreaterThan(now);
    expect(claims.exp).toBeLessThanOrEqual(now + MAX_VAPID_TOKEN_LIFETIME);
  });

  test("encrypts the payload with aes128gcm for the subscription only", async () => {
    const keys = generateVapidKeys();
    const subscription = await createTestSubscription(ENDPOINT);
    const other = await createTestSubscription(ENDPOINT);
    const request = buildWebPushRequest(subscription, PAYLOAD, {
      ...keys,
      subject: TEST_VAPID_SUBJECT,
    });
    const body = new Uint8Array(request.body ?? []);

    expect(request.headers["Content-Encoding"]).toBe("aes128gcm");
    expect(Buffer.from(body).includes(PAYLOAD)).toBe(false);
    expect(await decryptPushBody(subscription, body)).toBe(PAYLOAD);
    const wrongKeyAttempt = decryptPushBody(
      {
        ...other,
        keys: subscription.keys,
      },
      body,
    );

    expect(await rejectionOf(wrongKeyAttempt)).toBeInstanceOf(Error);
  });
});
