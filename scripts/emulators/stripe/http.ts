/// <reference types="node" />
import { randomBytes } from "node:crypto";
import type { IncomingHttpHeaders, IncomingMessage } from "node:http";
import { isString, parseJson, type JsonValue } from "../../lib/json.ts";

export type Params = { [key: string]: Param };

export type Param = string | number | boolean | null | Param[] | Params;

/** Stripe has two wire formats: v1 (form-encoded) and v2 (JSON, different errors). */
export type ApiMode = "v1" | "v2";

export type EmulatorRequest = {
  method: string;
  path: string;
  query: Params;
  /** Form or JSON body, parsed into nested values. */
  body: Params;
  headers: IncomingHttpHeaders;
  /** The emulator's own origin, for URLs it hands out. */
  origin: string;
};

export type Reply =
  | { kind: "json"; status: number; body: JsonValue; headers?: Record<string, string> }
  | { kind: "html"; status: number; body: string }
  | { kind: "redirect"; location: string };

export type Route = {
  method: "GET" | "POST";
  /** Matched against the whole path; capture groups become `params`. */
  pattern: RegExp;
  handler(req: EmulatorRequest, params: string[]): Reply | Promise<Reply>;
};

export const json = (body: JsonValue, status = 200): Reply => ({ kind: "json", status, body });
export const html = (body: string, status = 200): Reply => ({ kind: "html", status, body });
export const redirect = (location: string): Reply => ({ kind: "redirect", location });

export function randomId(prefix: string, length = 24): string {
  return `${prefix}_${randomBytes(length).toString("base64url").replaceAll(/[-_]/g, "").slice(0, length)}`;
}

export const nowSeconds = () => Math.floor(Date.now() / 1000);

type ErrorDetails = { type?: string; code?: string; message: string; param?: string };

type StripeErrorBody = { type: string; code?: string; param?: string; message: string };

/** A Stripe-shaped error response in the given API mode's format. */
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

/** Collapses objects keyed 0..n-1 (from `a[0]=…`) into arrays. */
function arrayify(value: Param): Param {
  if (!isParams(value)) return value;
  const entries = Object.entries(value).map(([k, v]) => [k, arrayify(v)] as const);
  const isList = entries.length > 0 && entries.every(([k], i) => k === String(i));

  return isList ? entries.map(([, v]) => v) : Object.fromEntries(entries);
}

// Assigning through these names walks `Object.prototype` on an ordinary object.
// `/?__proto__[success_url]=https://evil.example` would then stick for every
// later request, and `parseRequest` runs before the route checks the API key.
const PROTOTYPE_SEGMENTS = new Set(["__proto__", "constructor", "prototype"]);

function emptyParams(): Params {
  return Object.create(null);
}

/** Parses `a[b][0][c]=x` pairs, as the Stripe SDK encodes v1 bodies and queries. */
function parseBracketed(search: URLSearchParams): Params {
  const root = emptyParams();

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

      if (Object.prototype.hasOwnProperty.call(node, segment) && isParams(next)) {
        node = next;
        continue;
      }

      const child = emptyParams();
      node[segment] = child;
      node = child;
    }
  }

  const parsed = arrayify(root);

  return isParams(parsed) ? parsed : root;
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];

  for await (const chunk of req) chunks.push(Buffer.from(chunk));

  return Buffer.concat(chunks).toString("utf8");
}

export async function parseRequest(req: IncomingMessage, origin: string): Promise<EmulatorRequest> {
  const url = new URL(req.url ?? "/", origin);
  const raw = await readBody(req);
  const isJson = req.headers["content-type"]?.includes("application/json") ?? false;
  let body: Params;

  if (raw === "") {
    body = {};
  } else if (isJson) {
    const parsed = parseJson(raw);

    if (!isParams(parsed)) throw new Error("Stripe emulator JSON body must be an object");
    body = parsed;
  } else {
    body = parseBracketed(new URLSearchParams(raw));
  }

  return {
    method: req.method ?? "GET",
    path: url.pathname,
    query: parseBracketed(url.searchParams),
    body,
    headers: req.headers,
    origin,
  };
}

export function header(req: EmulatorRequest, name: string): string | undefined {
  const value = req.headers[name.toLowerCase()];

  return Array.isArray(value) ? value[0] : value;
}

function isParams(value: Param | undefined): value is Params {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads a nested string param, like `str(body, "product_data", "name")`. */
export function str(params: Params | undefined, ...path: string[]): string | undefined {
  let node: Param | undefined = params;

  for (const key of path) node = isParams(node) ? node[key] : undefined;

  return isString(node) ? node : undefined;
}

export function list(value: Param | undefined): Param[] {
  if (value === undefined) return [];

  return Array.isArray(value) ? value : [value];
}

export function obj(value: Param | undefined): Params {
  return isParams(value) ? value : {};
}
