import { secureHeaders } from "hono/secure-headers";

/**
 * Sends the security headers of every response.
 *
 * The content security policy only lets a page load what the instance itself serves, with nothing inline, and no
 * site may frame it. `Cross-Origin-Resource-Policy` is `same-site`, the reach of the session cookie, so that a web
 * client on a sibling domain can show the photos. `Strict-Transport-Security` is left to the reverse proxy, which
 * terminates TLS.
 */
export const sendSecurityHeaders = secureHeaders({
  contentSecurityPolicy: {
    defaultSrc: ["'self'"],
    baseUri: ["'self'"],
    formAction: ["'self'"],
    frameAncestors: ["'none'"],
    objectSrc: ["'none'"],
  },
  referrerPolicy: "no-referrer",
  permissionsPolicy: {
    camera: [],
    geolocation: [],
    microphone: [],
    payment: [],
    usb: [],
  },
  crossOriginResourcePolicy: "same-site",
  xFrameOptions: "DENY",
  strictTransportSecurity: false,
});
