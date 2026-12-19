/// <reference types="node" />
import { randomBytes } from "node:crypto";
import type { IncomingHttpHeaders, IncomingMessage } from "node:http";
import { text } from "node:stream/consumers";
import { Data, Result } from "effect";
import { parseJson } from "../../../shared/json.ts";
import type { JsonValue } from "../../../shared/json.ts";
import { isString } from "../../lib/json.ts";

/** Object map of parsed Stripe request query or form parameters keyed by field name. */
export type Params = { [key: string]: Param };

/** Recursive value type permitted inside parsed Stripe request parameters. */
export type Param = string | number | boolean | null | Param[] | Params;

/** Stripe API version shape (`"v1"` or `"v2"`) used when formatting error payloads. */
export type ApiMode = "v1" | "v2";

/** Normalised HTTP request passed to Stripe emulator route handlers. */
export type EmulatorRequest = {
  method: string;
  path: string;
  query: Params;
  body: Params;
  headers: IncomingHttpHeaders;
  origin: string;
};

/** Discriminated union representing a JSON, HTML, or HTTP redirect response from an emulator handler. */
export type Reply =
  | { kind: "json"; status: number; body: JsonValue; headers?: Record<string, string> }
  | { kind: "html"; status: number; body: string }
  | { kind: "redirect"; location: string };

/** Route definition pairing an HTTP method and path `RegExp` with a handler receiving regex capture groups. */
export type Route = {
  method: "GET" | "POST";
  pattern: RegExp;
  handler(req: EmulatorRequest, params: string[]): Reply | Promise<Reply>;
};

/** Builds a JSON `Reply` with the given body and HTTP status (defaults to `200`). */
export const json = (body: JsonValue, status = 200): Reply => ({ kind: "json", status, body });

/** Builds an HTML `Reply` with the given markup and HTTP status (defaults to `200`). */
export const html = (body: string, status = 200): Reply => ({ kind: "html", status, body });

/** Builds an HTTP redirect `Reply` targeting `location`. */
export const redirect = (location: string): Reply => ({ kind: "redirect", location });

/** Generates a Stripe-style identifier formatted as `${prefix}_` followed by up to `length` alphanumeric characters (defaults to `24`). */
export function randomId(prefix: string, length = 24): string {
  return `${prefix}_${randomBytes(length).toString("base64url").replaceAll(/[-_]/g, "").slice(0, length)}`;
}

/** Returns the current Unix epoch time floored to whole seconds. */
export const nowSeconds = () => Math.floor(Date.now() / 1000);

type ErrorDetails = { type?: string; code?: string; message: string; param?: string };

type StripeErrorBody = { type: string; code?: string; param?: string; message: string };

/** Builds a Stripe-formatted JSON error `Reply` for `"v1"` or `"v2"` API responses, defaulting `type` to `"invalid_request_error"`. */
export function stripeError(mode: ApiMode, status: number, details: ErrorDetails): Reply {
  const type = details.type ?? "invalid_request_error";

  const error: StripeErrorBody = {
    type,
    message: details.message,
  };

  if (details.code !== undefined) error.code = details.code;

  if (details.param !== undefined) error.param = details.param;

  const body: JsonValue =
    mode === "v2"
      ? { error: { type: error.type, code: error.code ?? type, message: error.message } }
      : { error };

  return json(body, status);
}

function arrayify(value: Param): Param {
  if (!isParams(value)) return value;
  const entries = Object.entries(value).map(([k, v]) => [k, arrayify(v)] as const);
  const isList = entries.length > 0 && entries.every(([k], i) => k === String(i));

  return isList ? entries.map(([, v]) => v) : Object.fromEntries(entries);
}

const PROTOTYPE_SEGMENTS = new Set(["__proto__", "constructor", "prototype"]);

function parseBracketed(search: URLSearchParams): Params {
  const root: Params = {};

  for (const [key, value] of search) {
    const segments = key.match(/[^[\]]+/g) ?? [key];

    if (segments.some((segment) => PROTOTYPE_SEGMENTS.has(segment))) continue;
    let node = root;

    for (let i = 0; i < segments.length; i++) {
      const segment = segments[i];

      if (i === segments.length - 1) {
        node[segment] = value;
        break;
      }

      const next = node[segment];

      if (Object.hasOwn(node, segment) && isParams(next)) {
        node = next;
        continue;
      }

      const child: Params = {};
      node[segment] = child;
      node = child;
    }
  }

  const parsed = arrayify(root);

  return isParams(parsed) ? parsed : root;
}

/** Failure returned when an incoming emulator request cannot be parsed, which Stripe reports as `400 invalid_request_error`. */
export class BadRequestError extends Data.TaggedError("BadRequestError")<{
  readonly operation: "parseRequestUrl" | "parseRequest";
  readonly reason: "InvalidUrl" | "UnreadableBody" | "InvalidJsonBody" | "JsonBodyNotObject";
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** Builds the Stripe-style `400 invalid_request_error` reply for a request that failed to parse. */
export function badRequestReply(error: BadRequestError): Reply {
  return stripeError("v1", 400, { message: error.message });
}

function parseBody(raw: string, isJson: boolean): Result.Result<Params, BadRequestError> {
  if (raw === "") return Result.succeed({});

  if (!isJson) return Result.succeed(parseBracketed(new URLSearchParams(raw)));

  const parsed = parseJson(raw);

  if (Result.isFailure(parsed)) {
    return Result.fail(
      new BadRequestError({
        operation: "parseRequest",
        reason: "InvalidJsonBody",
        message: "Invalid JSON request body. Send a valid JSON object.",
        cause: parsed.failure,
      }),
    );
  }

  if (!isParams(parsed.success)) {
    return Result.fail(
      new BadRequestError({
        operation: "parseRequest",
        reason: "JsonBodyNotObject",
        message: "The JSON request body must be an object. Send a JSON object.",
      }),
    );
  }

  return Result.succeed(parsed.success);
}

/**
 * Parses an incoming Node HTTP request's target against `origin` without reading its body.
 *
 * @returns The request URL, or `BadRequestError` when the target is not a valid URL.
 */
export function parseRequestUrl(
  req: IncomingMessage,
  origin: string,
): Result.Result<URL, BadRequestError> {
  const target = req.url ?? "/";

  if (URL.canParse(target, origin)) return Result.succeed(new URL(target, origin));

  return Result.fail(
    new BadRequestError({
      operation: "parseRequestUrl",
      reason: "InvalidUrl",
      message: "The request URL is invalid. Send a path such as /v1/customers.",
    }),
  );
}

/**
 * Reads an incoming Node HTTP request's JSON or form-encoded body and combines it with `url`, from `parseRequestUrl`, into an `EmulatorRequest`.
 *
 * @returns The request, or `BadRequestError` when the body cannot be read or a JSON body is not an object.
 */
export async function parseRequest(
  req: IncomingMessage,
  url: URL,
  origin: string,
): Promise<Result.Result<EmulatorRequest, BadRequestError>> {
  let raw: string;

  try {
    raw = await text(req);
  } catch (cause) {
    return Result.fail(
      new BadRequestError({
        operation: "parseRequest",
        reason: "UnreadableBody",
        message: "The request body could not be read. Resend the request.",
        cause,
      }),
    );
  }

  const body = parseBody(raw, req.headers["content-type"]?.includes("application/json") ?? false);

  if (Result.isFailure(body)) return Result.fail(body.failure);

  return Result.succeed({
    method: req.method ?? "GET",
    path: url.pathname,
    query: parseBracketed(url.searchParams),
    body: body.success,
    headers: req.headers,
    origin,
  });
}

/** Reads a case-insensitive header from `req`, taking the first element only when Node exposes an array (repeated headers are usually joined), or `undefined` when absent. */
export function header(req: EmulatorRequest, name: string): string | undefined {
  const value = req.headers[name.toLowerCase()];

  return Array.isArray(value) ? value[0] : value;
}

function isParams(value: Param | undefined): value is Params {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Traverses `params` along `path` and returns the leaf value if it is a string, otherwise `undefined`. */
export function str(params: Params | undefined, ...path: string[]): string | undefined {
  let node: Param | undefined = params;

  for (const key of path) node = isParams(node) ? node[key] : undefined;

  return isString(node) ? node : undefined;
}

/** Coerces a parameter value into an array, returning `[]` for `undefined` or wrapping a single scalar/object in a one-element array. */
export function list(value: Param | undefined): Param[] {
  if (value === undefined) return [];

  return Array.isArray(value) ? value : [value];
}

/** Returns `value` as a `Params` record when it is a plain parameter object, or an empty object otherwise. */
export function obj(value: Param | undefined): Params {
  return isParams(value) ? value : {};
}
