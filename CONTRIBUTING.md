# Contributing

Huia is a side project with one maintainer, so review is best-effort and I can only take on so much.

## What I'm looking for

Bug fixes, small improvements, and fixes to docs and tests. Small and medium pull requests that solve one problem are welcome.

## What I'm not looking for

Large pull requests and whole features. I have enough features on my plate for now, and a big diff takes longer to review than I have. A feature pull request I haven't agreed to may be closed unreviewed.

If your change is bigger than an obvious fix, [open an issue](https://github.com/blairlabs/huia/issues/new) first so you don't build something I'll have to decline.

## Size

Every pull request gets a `size:` label from `size:XS` to `size:XXL`, counted in changed lines with tests, lockfiles and whitespace left out. Aim for `size:L` (under 500 lines) or smaller. `size:XL` and larger will probably be closed unless we agreed the work beforehand.

## Before you open a pull request

1. Set up the project with [Get running](README.md#get-running). For a server of your own, see [Run Huia on your own server](docs/self-hosting.md).
2. Follow [AGENTS.md](AGENTS.md) for conventions, and use the terms in [GLOSSARY.md](GLOSSARY.md) in UI copy and errors.
3. Run `pnpm check:changed`.
4. Fill every section of [the pull request template](.github/pull_request_template.md), then run `pnpm check:pr-body <file>` on your description.

AI-assisted pull requests are fine. You are still responsible for understanding and verifying the change. End the description with the model and harness that did the work.

## Security

Don't open a public issue for a vulnerability. Follow [SECURITY.md](SECURITY.md).
