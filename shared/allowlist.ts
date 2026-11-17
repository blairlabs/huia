import { z } from "zod";
import { httpsLinkSchema } from "@/shared/organisations";

export const ALLOWLIST_TIMEOUT_MS = 5000;

const ALLOWLIST_URL_MAX_CHARS = 2000;
const ALLOWLIST_MESSAGE_MAX_CHARS = 500;
const ALLOWLIST_SECRET_BYTES = 32;

export const ALLOWLIST_UNAVAILABLE_MESSAGE =
  "We couldn't check your eligibility right now. Try again shortly.";

export const DEFAULT_ALLOWLIST_REFUSAL_MESSAGE =
  "This Event is open only to people on the Organisation's Allowlist.";

export const allowlistUrlSchema = httpsLinkSchema("Allowlist URL", ALLOWLIST_URL_MAX_CHARS);

export const allowlistLinkUrlSchema = httpsLinkSchema(
  "Allowlist refusal link",
  ALLOWLIST_URL_MAX_CHARS,
);

export const allowlistMessageSchema = z
  .string()
  .trim()
  .max(
    ALLOWLIST_MESSAGE_MAX_CHARS,
    `Keep the message under ${ALLOWLIST_MESSAGE_MAX_CHARS} characters`,
  );

export type AllowlistVerdict =
  | { kind: "allowed" }
  | { kind: "not-allowed" }
  | { kind: "error"; error: string };

export type AllowlistRefusal =
  | { kind: "not-allowlisted"; email: string; message: string; linkUrl: string | null }
  | { kind: "allowlist-unavailable" };

const allowlistResponseSchema = z.object({ allowed: z.boolean() });

export function allowlistVerdictFromResponse(status: number, body: string): AllowlistVerdict {
  if (status === 401) return { kind: "error", error: "401: unauthorised" };

  if (status !== 200) return { kind: "error", error: `${status}: unexpected status` };

  let parsed: unknown;

  try {
    parsed = JSON.parse(body);
  } catch {
    return { kind: "error", error: "200: the response wasn't JSON" };
  }

  const result = allowlistResponseSchema.safeParse(parsed);

  if (!result.success) {
    return { kind: "error", error: '200: expected { "allowed": true | false }' };
  }

  return result.data.allowed ? { kind: "allowed" } : { kind: "not-allowed" };
}

export function newAllowlistSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(ALLOWLIST_SECRET_BYTES));

  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
