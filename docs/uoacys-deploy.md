# UOACYS release deployments

[`deploy-uoacys.yml`](../.github/workflows/deploy-uoacys.yml) deploys each stable release tag, such as `v1.4.0`, to UOACYS after **Publish image** succeeds for it. It deploys the Convex backend from the tagged commit first. Then it deploys the tag's Artifact Registry digest to the Cloud Run service `huia` in `huia-uoacys`, and checks `/healthz`. Prerelease tags and pushes to `main` don't deploy. If Convex fails, Cloud Run is not touched.

## Set up once

1. In `huia-uoacys`, create the workload identity pool `github-actions` with an OIDC provider `huia-uoacys-deployer`. Use issuer `https://token.actions.githubusercontent.com`, map `google.subject=assertion.sub`, and set the attribute condition `assertion.repository == 'blairlabs/huia' && assertion.environment == 'uoacys-production'`.
2. Create the service account `huia-uoacys-deployer@huia-uoacys.iam.gserviceaccount.com` with no keys, and grant it:
   - `roles/iam.workloadIdentityUser` on itself, for `principal://iam.googleapis.com/projects/613597211222/locations/global/workloadIdentityPools/github-actions/subject/repo:blairlabs/huia:environment:uoacys-production`
   - `roles/run.developer` on the service `huia`
   - `roles/iam.serviceAccountUser` on the service's runtime service account
   - `roles/artifactregistry.reader` on the `huia` repository in `huia-releases`
3. In the Convex dashboard for the production deployment `fiery-goose-703`, generate a deploy key.
4. In GitHub, create the environment `uoacys-production`, limit it to the `main` branch, and add the key as the secret `UOACYS_CONVEX_DEPLOY_KEY`.
5. Set the repository variable `UOACYS_AUTO_DEPLOY` to `true`. Delete it to stop deploying.

## Roll back

Send traffic back to the previous revision:

```sh
gcloud run revisions list --service=huia --project=huia-uoacys --region=australia-southeast1
gcloud run services update-traffic huia --project=huia-uoacys --region=australia-southeast1 \
  --to-revisions=<previous revision>=100
```

The next deploy puts all traffic back on the latest revision. The Convex backend isn't rolled back. To roll it back too, run `npx convex deploy` with the same key from the previous tag, once you've checked that its schema still accepts the stored data.
