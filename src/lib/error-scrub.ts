import { z } from "zod";
import type { Breadcrumb, ErrorEvent, Exception, StackFrame } from "@sentry/react";
import { convexFunctionName, isUnexpectedError } from "@/lib/errors";

const TICKET_PATH = /\/t\/[^/?#\s]+/g;
const URL_SUFFIX = /((?:https?:\/)?\/[^\s?#]*)[?#]\S*/g;

const CONVEX_SERVER_ERROR =
  /(\[CONVEX [AMQ]\([^)\s]+\)\](?: \[Request ID: [^\]]+\])? Server Error)[\s\S]*/g;

const EMAIL = /[\w.%+-]+@[\w-]+(?:\.[\w-]+)+/g;
const BREADCRUMB_URL_KEYS = ["url", "from", "to"];

/** Strips query strings and hash fragments from `url` and masks Ticket paths (`/t/:token`). */
export function scrubUrl(url: string): string {
  const end = url.search(/[?#]/);
  const path = end === -1 ? url : url.slice(0, end);

  return path.replaceAll(TICKET_PATH, "/t/:token");
}

/** Redacts Convex server error stack trailers, URL query/hash suffixes, Ticket tokens, and email addresses from error text. */
export function scrubText(text: string): string {
  return text
    .replaceAll(CONVEX_SERVER_ERROR, "$1")
    .replaceAll(URL_SUFFIX, "$1")
    .replaceAll(TICKET_PATH, "/t/:token")
    .replaceAll(EMAIL, "[email]");
}

function scrubFrame(frame: StackFrame): StackFrame {
  return {
    ...frame,
    filename: frame.filename === undefined ? undefined : scrubUrl(frame.filename),
    abs_path: frame.abs_path === undefined ? undefined : scrubUrl(frame.abs_path),
  };
}

function scrubException(exception: Exception): Exception {
  const frames = exception.stacktrace?.frames;

  return {
    ...exception,
    value: exception.value === undefined ? undefined : scrubText(exception.value),
    stacktrace: frames ? { ...exception.stacktrace, frames: frames.map(scrubFrame) } : undefined,
  };
}

function scrubHeaders(headers: Record<string, string>) {
  return Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [
      name,
      name.toLowerCase() === "referer" ? scrubUrl(value) : value,
    ]),
  );
}

/** Returns a copy of a Sentry `ErrorEvent` with messages, referer headers, and exception stack frames scrubbed, `request` cut to its scrubbed URL, method, and headers, and `extra` cleared. */
export function scrubErrorEvent(event: ErrorEvent): ErrorEvent {
  const { request } = event;
  const exceptions = event.exception?.values;

  return {
    ...event,
    message: event.message === undefined ? undefined : scrubText(event.message),
    request: request && {
      url: request.url === undefined ? undefined : scrubUrl(request.url),
      method: request.method,
      headers: request.headers && scrubHeaders(request.headers),
    },
    exception: exceptions ? { values: exceptions.map(scrubException) } : event.exception,
    extra: undefined,
  };
}

/** Filters out expected errors and returns a scrubbed Sentry `ErrorEvent`, tagging and fingerprinting Convex function errors by function name. */
export function prepareErrorEvent(event: ErrorEvent, cause: unknown): ErrorEvent | null {
  if (!isUnexpectedError(cause)) return null;

  const scrubbed = scrubErrorEvent(event);
  const convexFunction = convexFunctionName(cause);

  if (convexFunction === undefined) return scrubbed;

  return {
    ...scrubbed,
    tags: { ...scrubbed.tags, convex_function: convexFunction },
    fingerprint: ["convex-function", convexFunction],
  };
}

/** Returns a copy of a Sentry breadcrumb with its message scrubbed and `url`, `from`, and `to` data fields stripped of query/hash suffixes and Ticket tokens. */
export function scrubBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb {
  const { data } = breadcrumb;
  const scrubbedData = data && { ...data };

  if (scrubbedData) {
    for (const key of BREADCRUMB_URL_KEYS) {
      const value = z.string().safeParse(scrubbedData[key]);

      if (value.success) scrubbedData[key] = scrubUrl(value.data);
    }
  }

  return {
    ...breadcrumb,
    message: breadcrumb.message === undefined ? undefined : scrubText(breadcrumb.message),
    data: scrubbedData,
  };
}
