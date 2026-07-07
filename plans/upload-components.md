# Reusable Upload Components Plan

## Context

- Add two reusable React uploader UI components inspired by UploadThing: an upload dropzone and an upload button.
- Existing upload flows are currently bespoke (`EventImageUpload`, `LogoUpload`, `SponsorLogos`) and duplicate hidden file input/button/preview state patterns.
- The requested dropzone needs an icon, "Choose files or drag and drop" copy, accepted file type/max-size copy supplied by the caller, a primary choose-file button, dashed rounded border, and previews for single and multiple selected files.
- Backend upload tracking is split across event image, org branding, and sponsor logo upload tables; pending blobs are cleaned up opportunistically, but there is no scheduled sweep for abandoned uploads.

## Approach

- Create reusable client-side components that own file picking/drag-and-drop interaction, client-side accept/max-size validation, preview rendering, and upload workflow state.
- Expose a higher-level upload workflow API/hook that accepts caller-provided upload config (`accept`, `maxBytes`, `multiple`) and caller-provided backend steps (`prepare`, `commit`, `cleanup`) so components can upload without duplicating per-surface plumbing.
- Keep server-side validation authoritative with existing Convex image validators; add an internal scheduled sweep that deletes stale pending upload blobs/rows across all upload tables.
- Refactor all existing upload surfaces to use the new components and workflow. For org icons, remove the current resize optimisation path and upload the original file like other image uploads.

## Files to modify

- `src/components/ui/upload.tsx` (new): `UploadDropzone`, `UploadButton`, file preview components, formatting/validation helpers.
- `src/lib/upload-workflow.ts` (new): higher-level workflow runner for Convex-style signed URL uploads.
- `src/lib/upload-storage.ts`: keep/reuse `postToUploadUrl`; optionally expose a generic alias if the new workflow should avoid image-specific naming.
- `src/lib/upload-image.ts`: either keep as a backwards-compatible wrapper or replace usages with `upload-workflow`.
- `src/lib/upload-icon.ts` and `src/lib/resize-image.ts`: remove from active use; delete if dead after refactor.
- `src/components/dashboard/event-settings-cards.tsx`: replace bespoke `EventImageUpload` input UI with `UploadDropzone` and shared workflow.
- `src/components/dashboard/logo-upload.tsx`: replace bespoke org icon/logo input UI with shared upload components; upload org icons without client resizing.
- `src/components/dashboard/printables/sponsor-logos.tsx`: replace hidden sponsor logo input/add button with `UploadButton` and shared multi-file-capable workflow.
- `convex/schema.ts`: add indexes/expiry metadata needed for sweeping stale upload records.
- `convex/uploads.ts` (new) or existing upload-owning modules: internal sweep mutation for stale pending upload cleanup.
- `convex/crons.ts`: schedule the upload cleanup cron.
- `convex/events.ts`, `convex/organizations.ts`, `convex/printables.ts`: set expiry metadata when preparing uploads and adjust cleanup helpers if the sweep needs shared helpers.

## Reuse

- `src/components/ui/button.tsx` for the dropzone primary choose button and upload button shell.
- `src/components/layout.tsx` `Row`/`Stack` layout primitives.
- `src/components/ui/spinner.tsx` for upload/busy states.
- `src/components/text.tsx` muted helper text styles.
- `src/lib/upload-storage.ts` (`postToUploadUrl`) for POSTing files/blobs to Convex signed upload URLs.
- Existing Convex upload mutations in `convex/events.ts`, `convex/organizations.ts`, and `convex/printables.ts` for authorization, storage validation, commit, and rollback semantics.
- `convex/lib/images.ts` `validateImageStorage` remains the authoritative server guard for image-only surfaces.
- Hugeicons icons already in use; `CloudUploadIcon`/`File01Icon` are available in `@hugeicons/core-free-icons` for the dropzone and generic file preview.
- Existing cron pattern in `convex/crons.ts` and batch reschedule pattern in `convex/checkouts.ts:sweepExpired`.

## Steps

- [ ] Add generic file helper types: accept string/labels, max-byte validation, human-readable size, image detection, preview URL lifecycle cleanup.
- [ ] Implement `upload-workflow` with a single-file runner and a multi-file runner. Each file should call caller-provided `prepare(file)` for `{ uploadUrl, context }`, POST via `postToUploadUrl`, then call caller-provided `commit({ file, storageId, context })`; if commit fails, call caller-provided `cleanup({ file, storageId, context })`.
- [ ] Default multiple uploads to sequential execution for predictable Convex mutation ordering and max-count behavior; keep the runner structured so concurrency can be added later if needed.
- [ ] Implement `UploadButton` as a reusable hidden-input wrapper supporting `accept`, caller-provided accepted-type label, caller-provided max bytes, `multiple`, `disabled`, busy state, validation errors, and `onUpload(files)`.
- [ ] Implement `UploadDropzone` with drag-over/drag-leave/drop handling, keyboard/click accessibility, `CloudUploadIcon`, required copy, dashed rounded border, primary "Choose files" button, accepted-type/max-size text, validation errors, and optional removal/reset of selected files.
- [ ] Implement preview rendering shared by both components: images use object URL thumbnails; non-images use a generic file icon plus name/size/type. Use a single large preview for one file and a responsive grid/list for multiple files.
- [ ] Refactor `EventImageUpload` to use `UploadDropzone` with `accept="image/webp,image/png,image/jpeg"`, accepted label `WebP, PNG, or JPEG`, max `4 MiB`, and the existing event image mutations wired through `upload-workflow`.
- [ ] Refactor `LogoUpload` to use shared components for icon/logo. Keep server limits (`512 KiB` icon, `4 MiB` logo) visible in the component and use direct original-file upload for both; remove `uploadIcon`/`resizeImage` usage.
- [ ] Refactor `SponsorLogos` to use `UploadButton` with `multiple` enabled, accepted label `WebP, PNG, or JPEG`, max `4 MiB`, and sequentially add each selected logo through the existing sponsor logo mutations.
- [ ] Add upload expiry metadata/indexes for pending upload rows and an internal cleanup sweep that deletes stale pending storage blobs and removes or clears stale upload rows without touching committed org/event/sponsor storage.
- [ ] Register a Convex cron for upload cleanup and use batch limits/rescheduling if a sweep finds many stale rows.

## Verification

- Run `pnpm typecheck` and `pnpm check`.
- Manually verify file selection through both `UploadButton` and `UploadDropzone`.
- Manually verify drag/drop onto the dropzone, keyboard focus, disabled states, and validation messages for disallowed type/oversized file.
- Verify image previews show actual thumbnails and non-image files show a generic file icon.
- Verify single-file replacement and multiple-file selection previews.
- Verify event image upload/remove/replace still works and shows the existing event image when present.
- Verify organisation icon/logo upload/remove/replace still works with no client-side resizing.
- Verify sponsor logos can add one or multiple selected images, preserve drag reordering/removal, and continue enforcing the max sponsor logo count server-side.
- Verify stale pending upload rows/blobs are deleted by running or invoking the cleanup sweep in development.
