# UOACYS release deployments

[`deploy-uoacys.yml`](../.github/workflows/deploy-uoacys.yml) deploys a published release to UOACYS: the Convex backend first, then the Cloud Run image digest built from the same commit. It is off until someone turns it on, and it touches nothing else. Publishing, the VPS installer and every other install stay as they are.

| Target       | Value                                                                                 |
| ------------ | ------------------------------------------------------------------------------------- |
| Cloud Run    | service `huia` in `huia-uoacys` (project number 613597211222), `australia-southeast1` |
| Convex       | production deployment `fiery-goose-703`                                               |
| Image source | `australia-southeast1-docker.pkg.dev/huia-releases/huia/huia`                         |

## When it runs

The workflow follows each completed **Publish image** run. It deploys only when all of these hold, and otherwise skips or fails without changing anything:

- The repository variable `UOACYS_AUTO_DEPLOY` is `true`.
- The publish run was a successful push of a stable tag such as `v1.4.0` in `blairlabs/huia`. Pushes to `main`, pull requests, manual publish runs and prerelease tags such as `v1.4.0-rc.1` never deploy.
- That publish attempt passed its `verify-release` check (the tagged commit is on `main` and CI passed on it) and its `Build and push` step.
- The tag still points at the published commit, and it is the newest stable tag. An older or replayed event exits without deploying.
- The tag resolves to one digest in both Artifact Registry and GHCR, with a single `linux/amd64` image whose labels name this repository, the commit and the version.
- The Cloud Run service is the pinned project, region and name. It is ready, sends all traffic to its latest revision, has one container, points `VITE_CONVEX_URL` and `VITE_CONVEX_SITE_URL` at `fiery-goose-703`, and serves `/healthz`.
- The revision it serves runs an Artifact Registry image whose commit is an ancestor of the release, so a deploy only moves forward.
- The Convex key is a production key for `fiery-goose-703`.

Then the job checks out the release commit, installs its locked production dependencies and runs `convex deploy` from that source. Only after Convex succeeds does it confirm the service hasn't changed and run `gcloud run services update --image=<registry>@<digest>`, which keeps every other setting of the service. The new revision is named `huia-rel-<run>-<attempt>`. The job then checks that this revision serves all traffic from the verified digest and answers `/healthz`.

Deploys run one at a time in the `uoacys-production` concurrency group, and a running deploy is never cancelled for a newer one. GitHub keeps one waiting run per group, so a newer release replaces an older one that hadn't started.

## Set up

Nothing below exists yet. Do it once, as someone who administers the two Google Cloud projects, the Convex deployment and the repository.

1. In `huia-uoacys`, create the workload identity pool `github-actions` and its OIDC provider `huia-uoacys-deployer`, which the workflow names. Use issuer `https://token.actions.githubusercontent.com`, map `google.subject=assertion.sub`, and set this attribute condition:

   ```text
   assertion.repository == 'blairlabs/huia' &&
   assertion.environment == 'uoacys-production' &&
   assertion.ref == 'refs/heads/main' &&
   assertion.event_name == 'workflow_run' &&
   assertion.workflow_ref == 'blairlabs/huia/.github/workflows/deploy-uoacys.yml@refs/heads/main'
   ```

2. Create the service account `huia-uoacys-deployer@huia-uoacys.iam.gserviceaccount.com` with no project roles and no keys. Grant it only:
   - `roles/iam.workloadIdentityUser` on itself, for `principal://iam.googleapis.com/projects/613597211222/locations/global/workloadIdentityPools/github-actions/subject/repo:blairlabs/huia:environment:uoacys-production`.
   - `roles/run.developer` on the Cloud Run service `huia` only.
   - `roles/iam.serviceAccountUser` on the service's runtime service account only.
   - `roles/artifactregistry.reader` on the `huia` repository in `huia-releases` only.
3. In the Convex dashboard for `fiery-goose-703`, generate a production deploy key named for this workflow. It starts with `prod:fiery-goose-703|`. Convex has no narrower key: it can deploy and administer that one deployment.
4. In GitHub, create the environment `uoacys-production`. Limit its deployment branches to `main`, and add the key as the environment secret `UOACYS_CONVEX_DEPLOY_KEY`. Add required reviewers too if a person should approve each deploy.
5. Before the first deploy, Cloud Run must already serve an image from Artifact Registry, for example a `sha-` image from `main`. A service still on GHCR fails the check above.

## Turn it on or off

Set the repository variable `UOACYS_AUTO_DEPLOY` to `true` to turn it on. The next stable tag that publishes successfully deploys.

To turn it off, delete the variable or set it to anything else, and new runs are skipped. Cancel any run that is already waiting in Actions, but don't cancel one whose deploy step has started; see below. Removing the environment secret or the service account binding also stops deploys, but they then fail instead of skipping.

There is no manual deploy of a chosen release. To repeat a deploy, re-run the failed jobs of its **Deploy UOACYS** run. The same checks run again, and the same release deploys again.

## If a deploy fails

The step summary names the release, its digest and the revision that was serving before.

- **Before Convex:** nothing changed. Fix the cause and re-run the failed jobs.
- **Convex deploy failed:** Cloud Run was not changed. Check the deployment history in the Convex dashboard, where each deploy is labelled `<tag> <commit> (UOACYS run <id>)`, and confirm which backend is live before you re-run. If the release needs a decision Convex asks for, such as an index change on a large table, deploy it by hand once you have decided.
- **Convex deployed, Cloud Run update or smoke check failed:** the backend is the new release. The site runs the previous image, or a new revision that failed `/healthz`. Nothing rolls back on its own, because an older backend may not accept data the new one has written. Either fix the cause and re-run the failed jobs, or send traffic back with `gcloud run services update-traffic huia --project=huia-uoacys --region=australia-southeast1 --to-revisions=<previous revision>=100`. Pinned traffic fails the next run's check, so restore it with `--to-latest` once a good revision is the latest.
- **Backend rollback:** only by hand, by deploying an older tag's `convex/` with the same key, after checking that its schema accepts the data now stored.

## What is not proven

[`scripts/test-uoacys-deploy.sh`](../scripts/test-uoacys-deploy.sh) runs in CI against mocks of GitHub, gcloud, Docker, curl and Convex. It covers the triggers that must and must not deploy, mismatched digests, labels and targets, a backwards release, and failures at each stage. Nothing has run against real systems. Rehearse once on a non-production Cloud Run service and Convex deployment, with the pinned names changed on a branch, before turning it on. These are unproven:

- The pool condition and roles above are enough, and no more than the job needs.
- The job token can read the private GHCR package from a `workflow_run` job.
- `gcloud run services describe` and `revisions describe` return the fields the checks read, including `status.imageDigest`, and the service URL matches the expected `run.app` form.
- The service sets both Convex URLs as plain environment values, and `/healthz` answers without credentials.
- `convex deploy` with a deploy key runs without prompting on GitHub's runner, and fails rather than waits when it would ask.
- GitHub reports the tag name as `head_branch` for a tag-triggered publish run.
- Whether turning the variable off skips a run that is already waiting in the concurrency group.
