# Contributing

At the moment, I am only accepting bug fixes and small improvements. Small pull requests which solve one problem are welcome.

If your change is large, [open an issue](https://github.com/blairlabs/huia/issues/new) first else your PR will be closed.

## Screenshots

The README hero and the landing page dashboard are captured from the seeded data. To retake them after a UI change, run:

```sh
pnpm screenshots
```

It resets and seeds the local database, reuses a running `pnpm dev` or starts one, signs in as the seeded admin, and writes each screenshot listed in [scripts/screenshots.ts](scripts/screenshots.ts). It needs Google Chrome installed. Add a screenshot by adding an entry to that list.

## Security

Don't open a public issue for a vulnerability. Follow [SECURITY.md](SECURITY.md).
