# Allowlist

An allowlist-only Event accepts a public Registration, Waitlist Entry or Checkout only for an email your endpoint allows. Lectern asks after the person enters a correct Verification code. It stores no list and caches no answers.

## Set it up

1. Deploy an endpoint that answers the request below.
2. In **Settings → Allowlist**, save its https URL and select **Generate secret**. Copy the secret into your endpoint's configuration. Lectern shows it once.
3. Select **Test** with an email you expect to be allowed.
4. Turn on **Allowlist only** in an Event's **Registration** settings.

**Regenerate** replaces the secret at once. Until your endpoint has the new one, every check fails and allowlist-only Events refuse everyone.

## Request

```http
POST <URL>
Authorization: Bearer <secret>
Content-Type: application/json

{ "email": "ana@example.com" }
```

The email is trimmed and lowercased. Lectern does not follow redirects.

## Response

| Response                                             | Result                                 |
| ---------------------------------------------------- | -------------------------------------- |
| `200` with `{ "allowed": true }`                     | The person can continue.               |
| `200` with `{ "allowed": false }`                    | Refused with your not-allowed message. |
| `401`                                                | Couldn't check: the secret is wrong.   |
| Any other status, body or no answer within 5 seconds | Couldn't check.                        |

`allowed` must be a JSON boolean. `"true"`, `1` or a missing field counts as a malformed body.

When Lectern couldn't check, the person sees "We couldn't check your eligibility right now. Try again shortly." and the error appears under **Last error** in Settings.

Existing Registrations and Waitlist Entries stay when an email leaves the Allowlist or an Event turns on Allowlist only. Admin imports and edits never call the endpoint.

## Example: Next.js route

This App Router handler allows the emails in the `ALLOWLIST_EMAILS` environment variable, separated by commas. Replace `isAllowed` with a lookup in your own system.

```ts
// app/api/lectern-allowlist/route.ts
import { timingSafeEqual } from "node:crypto";

const secret = process.env.LECTERN_ALLOWLIST_SECRET ?? "";

const allowedEmails = new Set(
  (process.env.ALLOWLIST_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean),
);

function hasSecret(request: Request): boolean {
  const expected = Buffer.from(`Bearer ${secret}`);
  const received = Buffer.from(request.headers.get("authorization") ?? "");

  return (
    secret !== "" && expected.length === received.length && timingSafeEqual(expected, received)
  );
}

async function isAllowed(email: string): Promise<boolean> {
  return allowedEmails.has(email);
}

export async function POST(request: Request): Promise<Response> {
  if (!hasSecret(request)) return new Response(null, { status: 401 });

  const body: unknown = await request.json().catch(() => null);
  const email = typeof body === "object" && body !== null && "email" in body ? body.email : null;

  if (typeof email !== "string") return new Response(null, { status: 400 });

  return Response.json({ allowed: await isAllowed(email) });
}
```
