import { generateRequestDetails, generateVAPIDKeys, sendNotification } from "web-push";
import type { PushSubscription, RequestDetails, VapidDetails, VapidKeys } from "web-push";

export type { PushSubscription, RequestDetails, VapidDetails, VapidKeys };

/**
 * Generates the VAPID key pair of the server.
 *
 * @returns The public key, which browsers need to subscribe, and the private key, which must stay secret.
 */
export function generateVapidKeys(): VapidKeys {
  return generateVAPIDKeys();
}

/**
 * Builds the signed and encrypted request of a push message without sending it.
 *
 * Only the browser of the subscription can read the payload.
 */
export function buildWebPushRequest(
  subscription: PushSubscription,
  payload: string,
  vapid: VapidDetails,
): RequestDetails {
  return generateRequestDetails(subscription, payload, { vapidDetails: vapid });
}

/**
 * Sends a push message to a browser through its push service.
 *
 * @returns The HTTP status of the push service, 201 when it accepted the message.
 * @throws When the push service answers with an error status, for example 410 when the subscription has expired.
 */
export async function sendWebPush(
  subscription: PushSubscription,
  payload: string,
  vapid: VapidDetails,
): Promise<number> {
  const result = await sendNotification(subscription, payload, { vapidDetails: vapid });

  return result.statusCode;
}
