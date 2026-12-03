import type { OpenAPIHono } from "@hono/zod-openapi";
import { API_PREFIX } from "../src/utils/openapi";
import { WEB_ORIGIN, bearer } from "./accounts";
import type { DocumentedRoute, RowRequest } from "./authorization-rows";

/**
 * Fills the parameters of a path as the OpenAPI document writes it, such as `/groups/{groupId}`.
 *
 * @param path - Path with its `{name}` placeholders.
 * @param params - Value of each parameter, encoded into the path.
 * @returns The path to request, without the prefix of the API.
 * @throws {Error} If a parameter of the path has no value.
 */
export function fillPath(path: string, params: Readonly<Record<string, string>>): string {
  return path.replaceAll(/\{(\w+)\}/g, (_placeholder, name: string) => {
    const value = params[name];

    if (value === undefined) {
      throw new Error(`The path ${path} needs a value for the parameter ${name}.`);
    }

    return encodeURIComponent(value);
  });
}

/** Headers of a request from the web client, signed in with the token when there is one. */
export function requestHeaders(token: string | undefined): Record<string, string> {
  return {
    origin: WEB_ORIGIN,
    ...(token === undefined ? {} : bearer(token)),
  };
}

/** Builds a request from the web client, with a multipart body or a JSON body when there is one. */
export function requestInit(method: string, token: string | undefined, body: unknown, form?: FormData): RequestInit {
  if (form !== undefined) {
    return {
      method,
      headers: requestHeaders(token),
      body: form,
    };
  }

  if (body === undefined) {
    return {
      method,
      headers: requestHeaders(token),
    };
  }

  return {
    method,
    headers: {
      ...requestHeaders(token),
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  };
}

/**
 * Sends a request to a route of the versioned API, as the OpenAPI document declares it.
 *
 * @param app - Application to call.
 * @param route - Method and path of the route, as the document writes them.
 * @param request - Every path parameter, the query and the body of the request.
 * @param token - Token of the session; none for a request without a session.
 * @returns The response.
 */
export async function sendRouteRequest(
  app: OpenAPIHono,
  route: DocumentedRoute,
  request: RowRequest,
  token: string | undefined,
): Promise<Response> {
  const { params = {}, query = {}, body, form } = request;
  const path = fillPath(route.path, params);
  const search = new URLSearchParams(query).toString();
  const url = search === "" ? `${API_PREFIX}${path}` : `${API_PREFIX}${path}?${search}`;

  return await app.request(url, requestInit(route.method.toUpperCase(), token, body, form));
}
