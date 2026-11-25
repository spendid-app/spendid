import { generateRequestDetails, generateVAPIDKeys, sendNotification } from "web-push";
import type { PushSubscription, RequestDetails, VapidDetails, VapidKeys } from "web-push";

export type { PushSubscription, RequestDetails, VapidDetails, VapidKeys };

/**
 * Generates a VAPID key pair for the server.
 *
 * @returns The public key, given to browsers when they subscribe, and the private key that signs every request.
 */
export function generateVapidKeys(): VapidKeys {
  return generateVAPIDKeys();
}

/**
 * Builds the encrypted, VAPID-signed request of a push message without sending it.
 *
 * @param subscription - Subscription of the browser.
 * @param payload - Text of the message, encrypted for the browser with aes128gcm.
 * @param vapid - Keys and subject of the server.
 * @returns The method, headers, body and endpoint of the request.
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
 * @param subscription - Subscription of the browser.
 * @param payload - Text of the message, encrypted for the browser with aes128gcm.
 * @param vapid - Keys and subject of the server.
 * @returns The HTTP status of the push service, 201 when it accepted the message.
 */
export async function sendWebPush(
  subscription: PushSubscription,
  payload: string,
  vapid: VapidDetails,
): Promise<number> {
  const result = await sendNotification(subscription, payload, { vapidDetails: vapid });

  return result.statusCode;
}
