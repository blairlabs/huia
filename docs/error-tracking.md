# Error tracking

Huia sends browser errors to the Sentry DSN you configure. It is off by default. Turning it on uses your own account and project.

Error tracking is for whoever runs the deployment. Business events an Admin can act on, such as a Payment dispute or a failed refund, go to Notifications instead.

## Browser

Set `VITE_SENTRY_DSN` in `.env`, then deploy, as [Deploy Huia for your organisation](self-hosting.md#settings) describes. The Worker passes it to the browser. Without it the SDK is never loaded. Remove it and deploy again to turn reporting off.

The DSN is passed to the Sentry SDK as given, so it is the only setting the browser needs.

The browser reports errors only. It records no performance traces, no session replays, no console output and no clicks or typing.

## Source maps

A deploy uploads no source maps by default, so crash stacks read as minified code.

To get readable stacks, set these in the environment of `pnpm alchemy deploy`. The build uploads the maps to Sentry and then deletes them, so the site never serves them.

| Variable              | Purpose                                                                       |
| --------------------- | ----------------------------------------------------------------------------- |
| `SENTRY_AUTH_TOKEN`   | Uploads source maps. Keep it out of `.env` files you share.                   |
| `SENTRY_ORG`          | Organisation slug for the upload.                                             |
| `SENTRY_PROJECT`      | Project slug for the upload.                                                  |
| `SENTRY_URL`          | Sentry URL for the upload. Leave unset for sentry.io.                         |
| `VITE_SENTRY_RELEASE` | Release name for the upload, also sent with each event, such as a commit SHA. |

```sh
VITE_SENTRY_RELEASE="$(git rev-parse HEAD)" \
  SENTRY_ORG=example SENTRY_PROJECT=huia SENTRY_URL=https://errors.example.com \
  SENTRY_AUTH_TOKEN=... \
  pnpm alchemy deploy --stage production
```

Maps are built only when the token, organisation, project and release are all set, and only when the deploy builds the site again.

## Convex backend

Huia has no backend reporting code. Turn on Convex's own exception reporting and give it the same DSN:

- **Convex Cloud Pro**: Deployment Settings → Integrations → Sentry.
- **Convex Cloud free**: not available. Server bugs reach Sentry only through the browser, as described below, and the full error stays in the Convex dashboard logs.

Huia writes each of its own Convex log lines as one JSON object with `level`, `message` and named fields, such as `checkoutId` or `stripeSessionId`, so you can search the logs for a field.

- `error`: someone has to act, or something was lost.
- `warn`: it failed, but Huia retries or recovers.
- `info`: a rare event worth knowing about.

An unexpected error is logged as `errorNames`, `errorMessages`, `errorCodes` and `errorStacks`: the first item of each list is the error, and the rest are its causes. Email addresses, Ticket tokens and URL query strings are replaced as in the browser's reports. Convex adds its own line for a function that throws, and Huia can't change that one.

## Web server

The web server, a Cloudflare Worker, writes each unexpected failure as one JSON line in the same shape as the Convex lines above. Read them in the Worker's logs in the Cloudflare dashboard. Successful requests aren't logged, and neither is a message meant for the person using Huia, such as "Event not found".

| `message`                                                | What failed                                                                                                    |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `Page could not be loaded`                               | A page's data, so the visitor saw an error page.                                                               |
| `Page could not be rendered`                             | A part of a page. The browser tries that part again.                                                           |
| `Server route failed`                                    | A known failure in a route such as `/events.json` or `/api/auth/$`, often because Convex could not be reached. |
| `Convex answered with a server error`                    | Sign-in or a verification code request. The full error is in the Convex logs.                                  |
| Starts with `Convex refused a verification code request` | The proxy secrets on the web server and Convex differ, so no visitor can get a code.                           |
| `Request failed`                                         | Anything else, usually a bug.                                                                                  |
| Starts with `MCP` or `The MCP SDK`                       | An AI assistant's request.                                                                                     |

Each line has the `route` pattern, such as `/t/$token`, the `method` and the `status`. It never has the full URL, query string, cookies, headers or body. An MCP tool that fails has `status` 200, because MCP reports the error inside a successful response.

- `convexRequestId` is there when a Convex function failed. Search the Convex logs for it to see the full error.
- `severity` is `ERROR`, `WARNING` or `INFO`.

## What reaches Sentry

**From the browser**, for an error that is not a message meant for the person using Huia:

- the error message and stack, with email addresses replaced by `[email]`;
- page, referring page and request URLs, with the query string and fragment removed and `/t/<token>` replaced by `/t/:token`;
- navigation and network breadcrumbs, scrubbed the same way;
- the browser and operating system, from the User-Agent header.

The browser cuts a Convex server error down to its function name (tagged `convex_function`) and Request ID, even when the backend sends the full message. Search the Convex dashboard logs, or the backend's own event, for that Request ID to see the full error.

The browser never sends a user id, cookies, request bodies or form input.

**From Convex**, the built-in integration sends, for every failed function call:

- the error message and stack;
- any `ConvexError` data, which is a message string or `{ ZodError: [{ path, message }] }` validation issues;
- `user.id`, the caller's `issuer|subject`, where the subject is Huia's own opaque user ID (Admins only, since Participants don't sign in);
- `user.ip_address`, for every caller, Participants included;
- tags for the function name, function type and Request ID.

It reports every thrown `ConvexError` too, including messages meant for the person using Huia, such as "Event not found". A failed webhook is reported twice, once for the action and once for the HTTP action.

Huia keeps email addresses, Participant Field answers and Ticket tokens out of its own error messages. Two kinds of message can still carry them: a Convex argument validation error quotes the rejected value, and an error from Stripe or Resend may quote an address.

## Required Sentry settings

The backend integration has no scrubbing hook, so set these in Sentry:

1. Turn off IP address storage. In Sentry: Project Settings → Security & Privacy → Prevent Storing of IP Addresses.
2. Turn on server-side data scrubbing for email addresses.
3. Add an inbound filter that drops events whose message contains `Uncaught ConvexError`, so expected failures don't bury real ones or use up your quota. On sentry.io this filter needs a Business plan; elsewhere, mute those issues instead.

## Known gaps

- An error thrown before the SDK finishes loading, or after it fails to load, is missed unless React catches it or Huia reports it.
- Errors in the web server aren't sent to Sentry, but each one is in the Worker's logs, as described above. A few failures inside the server's own libraries, such as an error in a page's `head` or an unhandled promise rejection, are printed there as plain text.
- A wrong `STRIPE_WEBHOOK_SECRET` or `RESEND_WEBHOOK_SECRET` makes every webhook return 400. The Convex logs have a warning for each one, but there is no error report, because anyone can send a request with a bad signature. Stripe emails the account owner when a webhook endpoint keeps failing. Keep those emails on.
