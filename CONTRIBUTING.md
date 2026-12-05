# Contributing

At the moment, I am only accepting bug fixes and small improvements.

If your change is large, [open an issue](https://github.com/blairlabs/huia/issues/new) first else your PR will be closed.

## PR size labels

[PR size](.github/workflows/pr-size.yml) uses `pull_request_target` because a
`pull_request` run from a fork has a read-only token and cannot apply a label.
The job uses the GitHub API to count changed lines and set a label. Keep it
API-only: do not check out PR code, run commands from a PR, or pass secrets to it.

[GitHub blocks `pull_request_target` by default in public repositories](https://github.blog/changelog/2026-11-02-pull_request_target-blocked-by-default-december-2/).
In **Settings → Actions → Policies**, keep an active repository policy named
**Allow PR size labels** that targets exactly `.github/workflows/pr-size.yml`
and allows only `pull_request_target`. Do not allow it repository-wide.

If PR size fails at startup with no jobs, check the run's annotations and
**Settings → Actions → Policy insights**. After restoring the policy, verify
that a new or updated PR gets one `size:*` label.
