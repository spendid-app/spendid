import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { z } from "zod";
import { generatedOperationSchema, readExportedOperations, servedPath } from "../support/exported-document";
import type { ExportedOperation } from "../support/exported-document";

/** Folder of the Bruno collection, one `.bru` file per route, named after the operationId of the route. */
const COLLECTION_DIR = join(import.meta.dir, "..", "..", "..", "..", "bruno", "spendid");

/** Prefix of the URL of every request: the root of the instance, followed by the path that serves the route. */
const BASE_URL_VARIABLE = "{{baseUrl}}";

/** Folder of the environments of the collection, which hold variables and no request. */
const ENVIRONMENTS_DIR = "environments";

/**
 * Value of a variable in a body, a random identifier as the pre-request scripts of the collection set.
 *
 * Every variable that a body of the collection sends is an identifier (of a group, a participant, a mutation…), except
 * those of {@link VARIABLE_SAMPLES}.
 */
const VARIABLE_VALUE = "3f1c0a52-8a4e-4d61-9a0b-6f2a1c9e7b10";

/** Sample value of each variable of the environment that a body sends and that is not an identifier. */
const VARIABLE_SAMPLES: Readonly<Record<string, string>> = {
  baseUrl: "http://localhost:3000",
  email: "alice@example.org",
  password: "correct horse",
};

/** Value of a file field of a multipart body, which the document declares as a binary string. */
const FILE_FIELD_VALUE = "binary";

const HTTP_METHODS: readonly string[] = ["get", "put", "post", "delete", "patch"];

/** Method that changes nothing, which the server accepts without an `Origin`. */
const READ_METHOD = "get";

/** Value of the `Origin` header of a write, the origin of the instance that the collection calls. */
const ORIGIN_HEADER_VALUE = "{{baseUrl}}";

/**
 * Sample value of each variable that a pre-request script adds to a body, which another request of the collection keeps.
 *
 * `groupExport` is the body that "Export a group as JSON" answers, sent back by "Import a group".
 */
const SCRIPT_VARIABLE_SAMPLES: Readonly<Record<string, unknown>> = {
  groupExport: {
    format: "spendid.group",
    version: 1,
    exportedAt: "2026-05-01T10:00:00.000Z",
    group: { title: "Trip to Lisbon", description: null, icon: null, currencyCode: "EUR" },
    participants: [{ id: VARIABLE_VALUE, name: "Ada", archived: false }],
    categories: [],
    expenses: [],
  },
};

/** A field that a pre-request script adds to the body, `field: bru.getVar("variable")` inside `req.setBody`. */
const SCRIPT_BODY_FIELD = /(\w+): bru\.getVar\("(\w+)"\)/g;

/** A request of the Bruno collection, as far as the tests read it. */
type BrunoRequest = {
  /** Path of the file, relative to the collection. */
  readonly file: string;
  /** Name of the file without its extension, the operationId of its route in kebab case. */
  readonly name: string;
  readonly method: string;
  readonly url: string;
  /** Headers of the request, by name. */
  readonly headers: Readonly<Record<string, string>>;
  /** Mode of the body: `none`, `json` or `multipartForm`. */
  readonly bodyMode: string;
  /** Text of the JSON body, with its variables. */
  readonly jsonBody?: string;
  /** Names of the fields of the multipart body. */
  readonly formFields?: readonly string[];
  /** Fields that the pre-request script adds to the JSON body, with the variable that holds the value of each. */
  readonly scriptFields: Readonly<Record<string, string>>;
};

/** Reads the lines of a block of a `.bru` file, `name {` to the `}` that closes it at the start of a line. */
function blockLines(text: string, name: string): readonly string[] | undefined {
  const lines = text.split(/\r?\n/);
  const start = lines.indexOf(`${name} {`);

  if (start === -1) {
    return undefined;
  }

  const end = lines.indexOf("}", start);

  return lines.slice(start + 1, end);
}

/** Reads the value of a `key: value` line of a block. */
function blockValue(lines: readonly string[], key: string): string | undefined {
  const prefix = `${key}: `;

  return lines
    .map((line) => line.trim())
    .find((line) => line.startsWith(prefix))
    ?.slice(prefix.length);
}

function parseBrunoRequest(file: string, text: string): BrunoRequest | undefined {
  const method = HTTP_METHODS.find((candidate) => blockLines(text, candidate) !== undefined);

  if (method === undefined) {
    return undefined;
  }

  const lines = blockLines(text, method) ?? [];
  const headerLines = blockLines(text, "headers") ?? [];
  const jsonBody = blockLines(text, "body:json");
  const form = blockLines(text, "body:multipart-form");
  const script = (blockLines(text, "script:pre-request") ?? []).join("\n");
  const setBody = script.includes("req.setBody(") ? script : "";

  return {
    file,
    name: basename(file, ".bru"),
    method,
    url: blockValue(lines, "url") ?? "",
    headers: Object.fromEntries(
      headerLines.flatMap((line) => {
        const [name, ...value] = line.trim().split(": ");

        return name === undefined || name === "" ? [] : [[name, value.join(": ")]];
      }),
    ),
    bodyMode: blockValue(lines, "body") ?? "none",
    ...(jsonBody === undefined ? {} : { jsonBody: jsonBody.join("\n") }),
    ...(form === undefined ? {} : { formFields: form.map((line) => line.trim().split(":")[0] ?? "") }),
    scriptFields: Object.fromEntries(
      [...setBody.matchAll(SCRIPT_BODY_FIELD)].map(([, field, variable]) => [field, variable]),
    ),
  };
}

/** Reads every request of the collection. */
function readRequests(): readonly BrunoRequest[] {
  return readdirSync(COLLECTION_DIR, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".bru"))
    .map((entry) => relative(COLLECTION_DIR, join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
    .filter((file) => !file.startsWith(`${ENVIRONMENTS_DIR}/`))
    .flatMap((file) => parseBrunoRequest(file, readFileSync(join(COLLECTION_DIR, file), "utf8")) ?? []);
}

function kebabCase(operationId: string): string {
  return operationId.replaceAll(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

/** Path of a route with every parameter blanked, so that `{{groupId}}` and `{groupId}` compare equal. */
function pathShape(path: string): string {
  return path.replaceAll(/\{\{\w+\}\}|\{\w+\}/g, "{}");
}

function urlPath(request: BrunoRequest): string {
  return request.url.slice(BASE_URL_VARIABLE.length).split("?")[0] ?? "";
}

function queryNames(request: BrunoRequest): readonly string[] {
  const query = request.url.split("?")[1];

  return query === undefined ? [] : [...new URLSearchParams(query).keys()];
}

function scriptVariableSample(variable: string): unknown {
  if (!Object.hasOwn(SCRIPT_VARIABLE_SAMPLES, variable)) {
    throw new Error(`A pre-request script adds the variable ${variable} to a body, which has no sample value.`);
  }

  return SCRIPT_VARIABLE_SAMPLES[variable];
}

/**
 * Builds the body that Bruno sends.
 *
 * A JSON body gets each variable set and the fields of its pre-request script added; a multipart body, one value per
 * field.
 */
function sentBody(request: BrunoRequest): unknown {
  if (request.formFields !== undefined) {
    return Object.fromEntries(request.formFields.map((field) => [field, FILE_FIELD_VALUE]));
  }

  const body = z
    .record(z.string(), z.unknown())
    .parse(
      JSON.parse(
        (request.jsonBody ?? "").replaceAll(
          /\{\{(\w+)\}\}/g,
          (_variable, name: string) => VARIABLE_SAMPLES[name] ?? VARIABLE_VALUE,
        ),
      ),
    );

  for (const [field, variable] of Object.entries(request.scriptFields)) {
    body[field] = scriptVariableSample(variable);
  }

  return body;
}

const operations = readExportedOperations();
const allRequests = readRequests();
const requests = allRequests.filter((request) => request.url.startsWith(BASE_URL_VARIABLE));
const requestsByName = new Map(requests.map((request) => [request.name, request]));

function requestOf(operation: ExportedOperation): BrunoRequest {
  const request = requestsByName.get(kebabCase(operation.operationId));

  if (request === undefined) {
    throw new Error(`The Bruno collection has no request named ${kebabCase(operation.operationId)}.bru.`);
  }

  return request;
}

const operationCases = operations.map((operation) => [operation.operationId, operation] as const);

describe("Bruno collection", () => {
  test("every operation of the exported document has a request named after its operationId", () => {
    const missing = operations
      .map((operation) => `${kebabCase(operation.operationId)}.bru`)
      .filter((file) => !requestsByName.has(basename(file, ".bru")));

    expect(missing).toEqual([]);
  });

  test("every request is named after an operation of the exported document", () => {
    const names = new Set(operations.map((operation) => kebabCase(operation.operationId)));

    expect(requests.filter((request) => !names.has(request.name)).map((request) => request.file)).toEqual([]);
  });

  test("every write request sends the Origin header, so that the collection works with cookies on", () => {
    const withoutOrigin = allRequests
      .filter((request) => request.method !== READ_METHOD)
      .filter((request) => request.headers["Origin"] !== ORIGIN_HEADER_VALUE);

    expect(withoutOrigin.map((request) => request.file)).toEqual([]);
  });

  test.each(operationCases)("the request of %s has the method and the path of its route", (_id, operation) => {
    const request = requestOf(operation);
    const documentedQuery = operation.parameters
      .filter((parameter) => parameter.in === "query")
      .map((parameter) => parameter.name);

    expect(request.method).toBe(operation.method);
    expect(pathShape(urlPath(request))).toBe(pathShape(servedPath(operation)));
    expect(documentedQuery).toEqual(expect.arrayContaining([...queryNames(request)]));
  });

  test.each(operationCases)("the request of %s sends a body its route accepts, or none", (_id, operation) => {
    const request = requestOf(operation);

    if (operation.requestMediaTypes.length === 0) {
      expect(request.bodyMode).toBe("none");

      return;
    }

    expect(request.bodyMode).not.toBe("none");
    generatedOperationSchema(operation.operationId, "Body").parse(sentBody(request));
  });
});
