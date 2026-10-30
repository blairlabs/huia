# Deployment

CI builds the app into a container and pushes it to GHCR. The host runs that image behind Caddy, and the host config lives outside this repo. Convex stays on the Convex-hosted product, so the container carries no secrets.

The Convex deployment needs the `/convex` variables and the webhooks in [Real integrations](real-integrations.md).

## First admin

The first person to sign in becomes the admin. Anyone else who signs in gets a user row and the holding screen until an admin grants them access on **Access**. Lectern does not read Authentik groups. Lectern alone holds the list of admins.

On a fresh deployment with no organisation row, `ensureOrg` creates a public organisation named "Organisation" during the first sign-in, so sign-in does not fail with "Organisation is not set up". Rename the organisation in **Settings** after signing in.
