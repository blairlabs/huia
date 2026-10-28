# Lectern on uoacys

One stateless container serving TanStack Start's Nitro output. Caddy terminates TLS and proxies to it; Convex stays on the Convex-hosted product, so the app holds no secrets.

## Publishing

`.github/workflows/publish-image.yml` builds `Dockerfile` and pushes `ghcr.io/blairlabs/lectern:sha-<short>` on every push to `main`. Pull requests build the same image without pushing, so a broken Dockerfile fails review rather than a deploy.

The `VITE_*` values are compiled into the bundles, so they are build arguments. Set them as repository variables (`gh variable set VITE_CONVEX_URL --body ...`) before the first publish:

| Variable                   | Value                            |
| -------------------------- | -------------------------------- |
| `VITE_CONVEX_URL`          | Production deployment URL        |
| `VITE_APP_URL`             | Public app URL                   |
| `VITE_AUTHENTIK_ISSUER`    | Authentik issuer, trailing slash |
| `VITE_AUTHENTIK_CLIENT_ID` | Authentik public client id       |

The container takes one runtime variable, `PORT` (default `3000`).

Nitro bundles the server and its dependencies into `.output`, so the runtime image is the Node base image plus about 28 MB. `/healthz` is a Nitro handler (`health.ts`, wired in `nitro.config.ts`) and answers before the Start handler runs, so it never renders or touches Convex.

## Deploying

Copy `compose.yaml` to `/srv/uoacys/lectern/compose.yaml`, then replace the placeholder digest:

```bash
docker buildx imagetools inspect ghcr.io/blairlabs/lectern:sha-<short>
# image: ghcr.io/blairlabs/lectern@sha256:<digest>
```

```bash
docker compose -f /srv/uoacys/lectern/compose.yaml pull
docker compose -f /srv/uoacys/lectern/compose.yaml up -d
```

Rolling back means putting the previous digest back and running `up -d` again.

## Caddy

```caddyfile
lectern.<domain> {
    encode zstd gzip
    reverse_proxy app:3000 {
        health_uri /healthz
    }
}
```

Caddy owns TLS and compression. Nitro already sends `Cache-Control: public, max-age=31536000, immutable` for the hashed files under `/assets/*`, and no cache header for anything else, so Caddy does not need a header rule. The Compose healthcheck and Caddy's upstream check both use `/healthz`.
