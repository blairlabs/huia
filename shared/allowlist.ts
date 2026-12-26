import * as Result from "effect/Result";
import { z } from "zod";
import { parseJson } from "@/shared/json";
import { httpsLinkSchema } from "@/shared/organization-links";

/** Time budget in milliseconds for the Allowlist request, including reading its response body. */
export const ALLOWLIST_TIMEOUT_MS = 5000;

const ALLOWLIST_URL_MAX_CHARS = 2000;
const ALLOWLIST_MESSAGE_MAX_CHARS = 500;
const ALLOWLIST_SECRET_BYTES = 32;

/** Public retry message when eligibility cannot be checked, rather than when the endpoint denies it. */
export const ALLOWLIST_UNAVAILABLE_MESSAGE = "We couldn't check your eligibility. Try again soon.";

/** Public denial message used when the Organisation has not set a custom one. */
export const DEFAULT_ALLOWLIST_REFUSAL_MESSAGE =
  "This event is open only to people on the organisation's allowlist.";

/** Accepts an HTTPS endpoint URL or normalises blank input to an unset endpoint. */
export const allowlistUrlSchema = httpsLinkSchema("Allowlist URL", ALLOWLIST_URL_MAX_CHARS);

/** Accepts an HTTPS link to show on explicit denial, with blank input meaning no link. */
export const allowlistLinkUrlSchema = httpsLinkSchema(
  "Allowlist refusal link",
  ALLOWLIST_URL_MAX_CHARS,
);

/** Trims and bounds the custom denial message while allowing blank input to restore the default. */
export const allowlistMessageSchema = z
  .string()
  .trim()
  .max(
    ALLOWLIST_MESSAGE_MAX_CHARS,
    `Keep the message under ${ALLOWLIST_MESSAGE_MAX_CHARS} characters`,
  );

/** Endpoint outcome that distinguishes an explicit denial from a failed check with a diagnostic. */
export type AllowlistVerdict =
  | { kind: "allowed" }
  | { kind: "not-allowed" }
  | { kind: "error"; error: string };

/** Public submission refusal that carries the checked email and customisable copy only on explicit denial. */
export type AllowlistRefusal =
  | { kind: "not-allowlisted"; email: string; message: string; linkUrl: string | null }
  | { kind: "allowlist-unavailable" };

const allowlistResponseSchema = z.object({ allowed: z.boolean() });

/** Treats only HTTP 200 with a JSON boolean `allowed` field as a decision; all other replies are check errors. */
export function allowlistVerdictFromResponse(status: number, body: string): AllowlistVerdict {
  if (status === 401) return { kind: "error", error: "401: unauthorised" };

  if (status !== 200) return { kind: "error", error: `${status}: unexpected status` };

  const parsed = parseJson(body);

  if (Result.isFailure(parsed)) return { kind: "error", error: "200: the response wasn't JSON" };

  const result = allowlistResponseSchema.safeParse(parsed.success);

  if (!result.success) {
    return { kind: "error", error: '200: expected { "allowed": true | false }' };
  }

  return result.data.allowed ? { kind: "allowed" } : { kind: "not-allowed" };
}

/** Generates a cryptographically random hex string for authenticating requests to the Allowlist endpoint. */
export function newAllowlistSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(ALLOWLIST_SECRET_BYTES));

  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
