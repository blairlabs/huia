# Responsive Event images

Implemented on branch `responsive-event-images` (base `afa04ce`). Admin upload and replacement and visitor delivery were verified locally. All backend and browser testing used this worktree’s isolated anonymous Convex backend (`127.0.0.1:3212/3213`). No cloud deploy, production backfill, push or PR.

## Implementation

- `src/lib/resize-image.ts`, `shared/event-image-widths.ts`, `src/features/events/event-settings-pages.tsx`: the existing Admin control decodes once and encodes WebP at quality 0.8. The ladder is 480/960/1440 px, clamped to the source and deduplicated; the descriptor is the encoded canvas width. Height is capped at 2160 px with proportional scaling and integer rounding. The browser checks the existing 4 MiB input limit, rejects bitmaps above 24 MP after decode, and limits combined output to 4 MiB. Encoding completes before staging begins. No additional original is stored.
- `convex/events/images.ts`, `convex/tables/{events,uploads}.ts`: the existing `events:manage` mutations prepare one uniquely identified attempt per Event, check the width manifest, and register each file after its POST. Publication checks that the attempt is still current and complete and that Convex storage metadata reports non-empty WebP files with a combined size at or below 4 MiB. The manifest describes the intended widths; neither pixel dimensions nor WebP byte signatures are independently verified. Publication updates the largest storage ID and variant references together in one mutation.
- `convex/lib/{eventImages,storageReferences}.ts`, `convex/events/lifecycle.ts`, `convex/uploads.ts`: a replacement or removal drops old blobs only when no committed or staged references remain. Duplication shares the committed bundle, not the pending attempt. Event deletion, expiry, and orphan sweeping account for all variant slots through storage reference indexes. Older records with only `bannerStorageId` still render unchanged. Old pending records remain sweepable but cannot publish using the new bundle API.
- `convex/events/queries.ts`, `convex/organizations.ts`, `src/features/organisation/organisation-page.tsx`, `src/features/public-event/public-event-{page,banner}.tsx`: both public routes emit responsive image markup in SSR. The Organisation grid sizes reflect its one/two/three columns and 64 rem container; cards remain lazy. The Public Event banner accounts for the 22 rem Registration rail, gutter and 72 rem container, and requests high priority. Cropping, alt text and no-image behaviour are unchanged. Metadata, Admin thumbnails and feeds continue to use the primary URL (largest for a bundle; existing URL for a legacy image). The protected Event preview uses responsive banner markup too.

The transaction leaves the previous image visible if publication fails. On error, the client discards its own attempt; a newer attempt discards the superseded one. Removal and Event deletion also discard staged blobs. Registered abandoned blobs expire after one hour of inactivity and are removed by the upload sweep. Convex upload URLs do not bind the subsequent storage ID to the attempt: a POST that succeeds before a tab closes, loses its response, or loses the race to register can leave an **unregistered** blob for the existing orphan sweep (24-hour grace, then cron/batch latency). The decode ceiling applies after the browser has already allocated the bitmap; it cannot prevent that initial allocation.

## Verification

- `pnpm check:changed`: passed formatting, whole-project lint/typecheck, all 1,329 tests in 153 files, anti-slop typecheck, React Doctor, and Fallow. Fallow reported non-blocking warnings for an unlisted binary and two existing UI export aliases.
- `pnpm test convex/eventImages.test.ts shared/event-image-widths.test.ts`: 10 passed in the focused run. The suite covers the no-upscale ladder, legacy public projections, atomic publication with incomplete uploads rejected, bad metadata and aggregate bytes, rejected and superseded attempt cleanup, expiry, and shared references through duplication/removal/deletion. `convex/uploads.test.ts` checks that the orphan sweep keeps all committed and staged variants. The banner SSR tests cover the original `src`, absence of responsive descriptors for legacy, and absence of markup when there is no image.
- `pnpm dev` and `node /tmp/huia-responsive-upload.mjs`: signed in through local SSO as the seeded Olivia Admin. Replaced the four public card PNGs through Event Settings → General → Replace. Each success toast was followed by a changed Admin preview URL serving WebP. `ONLY_EVENT='Community Hackathon' node /tmp/huia-responsive-upload.mjs` also verified a first upload on the image-less draft. The new 960 px files were 5,028 B (Kids Coding Club), 5,148 B (Wrenfield Tech Night), 4,182 B (Woodworking for Beginners), and 3,348 B (Midwinter Dinner), excluding HTTP response headers.

### Browser smoke test: same sources, two production builds

Built the baseline at `afa04ce` before modifying the public views, and built the responsive version with `VITE_APP_URL=http://localhost:<port> pnpm build`. Served each with `PORT=<port> VITE_APP_URL=http://localhost:<port> NODE_ENV=production bun --env-file=.env.local <build>/server/index.mjs` (baseline `3115`, responsive `3116`). Both pointed at the same isolated local backend, first with the legacy seeded PNGs and then with variants generated from those exact PNG bytes through the Admin UI. Each source is 960×540 (519,823 B); this dataset correctly generates no 1440 px file.

`BENCH_URL=http://localhost:3115 node /tmp/huia-responsive-smoke.mjs` and `BENCH_URL=http://localhost:3116 EXTRA_DPR=1 node /tmp/huia-responsive-smoke.mjs` recorded one fresh-browser run per combination. Apple M5, 16 GiB RAM, Bun 1.4.4, Chromium 159.0.8154.6 headless, HTTP loopback with no compression proxy, Aurora enabled, browser cache disabled. Desktop: 1440×900 at 2× DPR without throttling. Mobile: 390×844 at 3× DPR, 4× CPU slowdown, 150 ms latency and 1.6/0.75 Mbit/s down/up. Recorded `currentSrc`, raw SSR markup and CDP `Network.loadingFinished.encodedDataLength` for the selected image response (includes HTTP headers), with LCP sampled at load + 2 seconds. The Organisation row reports the LCP card, which differed by profile but was the same before/after within each profile.

| Profile | Route                                         | Selected width before → after | Image transferred before → after | LCP before → after |
| ------- | --------------------------------------------- | ----------------------------: | -------------------------------: | -----------------: |
| Desktop | Organisation (`/`), Wrenfield Tech Night card |           960 PNG → 960w WebP |                520,170 → 5,494 B |       160 → 124 ms |
| Desktop | Public Event (`/events/wrenfield-tech-night`) |           960 PNG → 960w WebP |                520,170 → 5,494 B |        64 → 100 ms |
| Mobile  | Organisation (`/`), Kids Coding Club card     |           960 PNG → 960w WebP |                520,170 → 5,374 B |   15.512 → 3.464 s |
| Mobile  | Public Event (`/events/wrenfield-tech-night`) |           960 PNG → 960w WebP |                520,170 → 5,494 B |   10.184 → 3.020 s |

The two default profiles both selected `960w` at those pixel densities; the extra unthrottled mobile 1× check selected `480w` on both routes (2,638 B for the first card, 2,656 B for the banner). SSR included the responsive descriptors; the banner had `fetchpriority="high"`, cards remained lazy, and the mobile browser did not request the fourth card before scrolling. Transferred bytes fell about 99% for these seed images. Desktop LCP differences are small single-run observations, not evidence of a desktop speedup or regression. Uncompressed JS makes these LCP timings incomparable to the sibling worktree’s Caddy baseline.

### Existing three-run harness

Ran `BENCH_URL=http://localhost:3115 BENCH_RUNS=3 node /Users/jamesblair/Projects/huia/public-perf/scripts/bench-public-pages.ts` and the same command for `3116`; the sibling harness was read-only. Each build completed 18 of 24 samples and aborted on the first mobile Public Event sample with `Public benchmark did not observe the expected Aurora state on /events/wrenfield-tech-night.` The smoke test above supplies the paired mobile Event result instead. The candidate harness overlapped local checks, so treat these medians as supporting observations, not isolated measurements.

| Profile | Route        | Aurora median LCP before → after | CSS fallback median LCP before → after |
| ------- | ------------ | -------------------------------: | -------------------------------------: |
| Desktop | Organisation |                      96 → 108 ms |                            100 → 64 ms |
| Desktop | Public Event |                       56 → 76 ms |                           108 → 144 ms |
| Mobile  | Organisation |                 15.524 → 3.476 s |                       15.492 → 3.460 s |
| Mobile  | Public Event |          Not measured by harness |                Not measured by harness |

Raw logs, smoke JSONL and the local Playwright scripts were left in `/tmp/huia-responsive-*` on this machine. The benchmark candidate was built before the final lint edits and extraction of the banner component. The final production build passed, and `sips -g pixelWidth -g pixelHeight` confirmed that the two WebP files advertised on the rebuilt Public Event page were 480×270 and 960×540. The local dev server remains available at `http://localhost:3001`, and the final production build at `http://localhost:3116`.

## Follow-up

- Check upload encoding and EXIF orientation on Safari and a low-memory mobile device. Include large landscape and portrait photographs in visual quality tests; the benchmark fixtures are generated artwork.
- Profile a compressed production-like setup and physical phones before making field LCP claims. Consider a separate investigation of initial route JavaScript and first-card priority if the Organisation page remains slow; keep below-the-fold cards lazy.
