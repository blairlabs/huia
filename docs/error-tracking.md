# Error tracking

Huia sends browser errors to the Sentry DSN you configure. It is off by default, and a released image carries no DSN. Turning it on uses your own account and project.

Error tracking is for whoever runs the deployment. Business events an Admin can act on, such as a Payment dispute or a failed refund, go to Notifications instead.

## Browser

Set the DSN in the container environment, either by hand or with `huia setup error-tracking`. It is read when the container starts, so one image serves every deployment.

| Variable              | Where                 | Purpose                                                                |
| --------------------- | --------------------- | ---------------------------------------------------------------------- |
| `VITE_SENTRY_DSN`     | Container environment | Turns browser reporting on. Without it the SDK is never loaded.        |
| `VITE_SENTRY_RELEASE` | Container environment | Optional release name sent with each event, to tell deployments apart. |

The DSN is passed to the Sentry SDK as given, so it is the only setting the browser needs.

`huia setup error-tracking` explains what the browser sends, then asks for a DSN you paste from your project. Leave it blank to keep reporting off.

The browser reports errors only. It records no performance traces, no session replays, no console output and no clicks or typing.

## Source maps

Released images ship no source maps, so crash stacks read as minified code.

To get readable stacks, build your own image with your own Sentry settings. The build uploads maps to Sentry and then deletes them, so the image never serves them.

| Variable              | Where           | Purpose                                                            |
| --------------------- | --------------- | ------------------------------------------------------------------ |
| `SENTRY_AUTH_TOKEN`   | BuildKit secret | Uploads source maps. Pass it as a BuildKit secret, never an `ARG`. |
| `SENTRY_ORG`          | Build argument  | Organisation slug for the upload.                                  |
| `SENTRY_PROJECT`      | Build argument  | Project slug for the upload.                                       |
| `SENTRY_URL`          | Build argument  | Sentry URL for the upload. Leave unset for sentry.io.              |
| `VITE_SENTRY_RELEASE` | Build argument  | Release name for the upload; must match the running image.         |

```sh
docker build \
  --build-arg VITE_SENTRY_RELEASE="$(git rev-parse HEAD)" \
  --build-arg SENTRY_ORG=example --build-arg SENTRY_PROJECT=huia \
  --build-arg SENTRY_URL=https://errors.example.com \
  --secret id=sentry_auth_token,env=SENTRY_AUTH_TOKEN \
  .
```

Maps are built only when the token, organisation, project and release are all set. The DSN stays a runtime variable, so the image you build still serves any deployment.

## Convex backend

Huia has no backend reporting code. Turn on Convex's own exception reporting and give it the same DSN:

- **Self-hosted Convex**: available without a paid plan. Set `REDACT_LOGS_TO_CLIENT=true` on the backend so the browser gets the same short server errors as on Convex Cloud. Then create the sink with the deployment's admin key:

  ```sh
  curl -X POST "$CONVEX_URL/api/v1/create_log_stream" \
    -H "Authorization: Convex $CONVEX_ADMIN_KEY" -H "Content-Type: application/json" \
    -d '{"logStreamType":"sentry","dsn":"https://key@errors.example.com/2"}'
  ```

- **Convex Cloud Pro**: Deployment Settings → Integrations → Sentry.
- **Convex Cloud free**: not available. Server bugs reach Sentry only through the browser, as described below, and the full error stays in the Convex dashboard logs.

Huia writes each of its own Convex log lines as one JSON object with `level`, `message` and named fields, such as `checkoutId` or `stripeSessionId`, so you can search the logs for a field.

- `error`: someone has to act, or something was lost.
- `warn`: it failed, but Huia retries or recovers.
- `info`: a rare event worth knowing about.

An unexpected error is logged as `errorNames`, `errorMessages`, `errorCodes` and `errorStacks`: the first item of each list is the error, and the rest are its causes. Email addresses, Ticket tokens and URL query strings are replaced as in the browser's reports. Convex adds its own line for a function that throws, and Huia can't change that one.

## Web server

The web server, the frontend container, writes each unexpected failure as one JSON line in the same shape as the Convex lines above. Read them with `huia logs`, or with your host's log viewer. Successful requests aren't logged, and neither is a message meant for the person using Huia, such as "Event not found".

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
- `severity` is `ERROR`, `WARNING` or `INFO`, which Google Cloud Run reads. To find failures there, open Logs Explorer and search for `severity>=ERROR AND jsonPayload.route:*`.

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
- Errors in the web server aren't sent to Sentry, but each one is in the frontend container's logs, as described above. A few failures inside the server's own libraries, such as an error in a page's `head` or an unhandled promise rejection, are printed there as plain text.
- A wrong `STRIPE_WEBHOOK_SECRET` or `RESEND_WEBHOOK_SECRET` makes every webhook return 400. The Convex logs have a warning for each one, but there is no error report, because anyone can send a request with a bad signature. Stripe emails the account owner when a webhook endpoint keeps failing. Keep those emails on.
