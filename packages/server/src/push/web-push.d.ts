/**
 * Declarations of the functions of `web-push` that the server calls.
 *
 * The package ships no types and `@types/web-push` describes the 3.x API.
 */
declare module "web-push" {
  /** Keys of a browser subscription. */
  export type PushSubscriptionKeys = {
    p256dh: string;
    auth: string;
  };

  /** Subscription as returned by `PushSubscription.toJSON()` in the browser. */
  export type PushSubscription = {
    endpoint: string;
    keys: PushSubscriptionKeys;
  };

  /** VAPID key pair, base64url. */
  export type VapidKeys = {
    publicKey: string;
    privateKey: string;
  };

  /** VAPID identity of the sender. */
  export type VapidDetails = VapidKeys & {
    subject: string;
  };

  /** Options of a push request. */
  export type RequestOptions = {
    vapidDetails: VapidDetails;
    TTL?: number;
  };

  /** HTTP request that `sendNotification` would send. */
  export type RequestDetails = {
    method: string;
    headers: Record<string, string | number>;
    body: Buffer | null;
    endpoint: string;
  };

  /** Answer of the push service. */
  export type SendResult = {
    statusCode: number;
    body: string;
    headers: Record<string, string>;
  };

  /** Generates a P-256 VAPID key pair. */
  export function generateVAPIDKeys(): VapidKeys;

  /** Builds the encrypted, VAPID-signed request for a subscription without sending it. */
  export function generateRequestDetails(
    subscription: PushSubscription,
    payload: string | Buffer | null,
    options: RequestOptions,
  ): RequestDetails;

  /** Sends a push message; rejects with a `WebPushError` when the push service does not answer 2xx. */
  export function sendNotification(
    subscription: PushSubscription,
    payload: string | Buffer | null,
    options: RequestOptions,
  ): Promise<SendResult>;
}
