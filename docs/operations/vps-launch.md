# Launch on a VPS with Convex Cloud

Target: 30 organisers, up to 200 participants per event, and low registration concurrency. Complete the open gates in [launch-readiness.md](launch-readiness.md) before accepting real registrations.

## Prepare the environment

Use a separate Convex Cloud development deployment for rehearsals. Select the production deployment explicitly for launch. Keep production deployment credentials outside the app image and browser configuration.

Configure the Convex deployment with the real authentication issuer and client ID, public `APP_URL`, payment credentials and webhook signing secret, and email credentials and sender. The browser's authentication configuration must match the backend's provider configuration. Register the application's `/auth/callback` URL with the identity provider.

Leave `LOCAL_AUTH_ISSUER` and `STRIPE_API_BASE_URL` unset in the cloud deployment. The app must use the real identity provider and Stripe API, rather than development emulators. The application does not need a Convex deploy key at runtime.

Configure service webhooks at the Convex deployment's HTTP URL, with paths `/webhooks/stripe` and `/webhooks/resend`. These requests go directly to Convex rather than through the VPS. Verify signatures, retries and delivery with the actual configured endpoints in staging.

## Build the app image

The Dockerfile compiles browser configuration into the image. Supplying different runtime environment variables does not replace those compiled values. Build a separate image for each environment.

Set these shell variables to the intended environment's public configuration, then build:

```bash
docker build \
  --build-arg VITE_CONVEX_URL="$VITE_CONVEX_URL" \
  --build-arg VITE_APP_URL="$VITE_APP_URL" \
  --build-arg VITE_AUTHENTIK_ISSUER="$VITE_AUTHENTIK_ISSUER" \
  --build-arg VITE_AUTHENTIK_CLIENT_ID="$VITE_AUTHENTIK_CLIENT_ID" \
  --tag "lectern:$RELEASE" .
```

Use the Convex Cloud query URL for `VITE_CONVEX_URL`, not its HTTP webhook URL. Set `VITE_APP_URL` to the public HTTPS origin. Never put payment keys, signing secrets or email credentials in `VITE_` variables.

Tag each release with its source commit and keep the previously working image available for rollback. Deploy the backend and matching frontend together when a public function changes kind, as QR issuance does in this change. Old open browser tabs can retain the previous client until refreshed.

## Run behind HTTPS

The image already runs as the unprivileged `node` user. When the reverse proxy runs on the VPS host, bind the app to loopback:

```bash
docker run --detach \
  --name lectern \
  --restart unless-stopped \
  --security-opt no-new-privileges:true \
  --cap-drop ALL \
  --publish 127.0.0.1:3000:3000 \
  --log-opt max-size=10m \
  --log-opt max-file=3 \
  "lectern:$RELEASE"
```

If the proxy runs in Docker, connect both containers on a private Docker network instead and proxy to the app container's port 3000. Expose only the HTTPS proxy publicly. Configure certificate renewal and external uptime monitoring.

Do not run the development server, dev sign-in service or payment emulator on the production VPS. App restarts must not require a database reset; persistent application data lives in Convex Cloud.

## Verify and recover

1. Sign in as an organiser and as a person without access. Revoke an organiser and verify that their next operation fails.
2. Complete a controlled registration and payment. Verify one registration, one ticket and actual email delivery after duplicate webhook delivery.
3. Keep the ticket open across several QR expiry windows and scan its refreshed code. Scan twice and verify that the check-in count changes only once.
4. Restart the container and verify that registrations, tickets and campaign state remain available.
5. Exercise failure alerts, then restore a backup into a separate deployment and verify participant answers and referenced files as well as counts.
6. Record the image tag, backend revision, backup retention, acceptable data loss, expected recovery time and the person responsible for recovery.

A previous frontend image is only a safe rollback when it remains compatible with the current backend. Retain a database snapshot before production schema changes and rehearse recovery independently of frontend rollback.
