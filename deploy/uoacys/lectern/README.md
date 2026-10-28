# Lectern on uoacys

One stateless container serving `dist/client` and TanStack Start's server bundle. Caddy terminates TLS and proxies to it; Convex stays on the Convex-hosted product, so the app holds no secrets.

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
    @assets path /assets/*
    header @assets Cache-Control "public, max-age=31536000, immutable"
    reverse_proxy app:3000 {
        health_uri /healthz
    }
}
```

Caddy owns compression and cache headers, so `server.mjs` sets neither. `/healthz` returns `ok` before the app renders or Convex is touched, which is what both the Compose healthcheck and Caddy's upstream check use.
