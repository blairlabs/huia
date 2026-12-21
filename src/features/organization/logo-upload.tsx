import { useMutation } from "convex/react";
import { Effect, Result } from "effect";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { LOGO_MAX_BYTES } from "@/shared/limits";
import { CONNECTION_FAILED_MESSAGE } from "@/lib/connection";
import { getUserErrorMessage } from "@/lib/errors";
import type { CurrentPreview } from "@/components/ui/upload";
import { ImageThumbnail } from "@/components/image-thumbnail";
import { AutoSaveImage } from "@/components/settings/auto-save-controls";
import { SettingsRow } from "@/components/settings/settings-layout";
import { isUploadUnreachable } from "@/lib/upload-storage";
import { uploadFailureCause, uploadFileWithWorkflow, uploadStep } from "@/lib/upload-workflow";
import { imageResizeFailureMessage, RESIZE_IMAGE_MAX_BYTES, resizeImage } from "@/lib/resize-image";
import { runClientEffect } from "@/lib/run-client-effect";

type OrgImageKind = Doc<"orgBrandingUploads">["field"];

/** Upload row for the Organisation's icon or logo that registers the storage object, updates branding, and supports removal. */
export function LogoUpload({
  kind,
  currentPreview,
  disabled,
}: {
  kind: OrgImageKind;
  currentPreview?: CurrentPreview | null;
  disabled?: boolean;
}) {
  const generateUploadUrl = useMutation(api.organizations.generateBrandingUploadUrl);
  const registerBrandingStorage = useMutation(api.organizations.registerBrandingStorage);
  const updateBranding = useMutation(api.organizations.updateBranding);
  const cleanupUpload = useMutation(api.organizations.cleanupBrandingUpload);
  const removeIcon = useMutation(api.organizations.removeIcon);
  const removeLogo = useMutation(api.organizations.removeLogo);
  const hasImage = Boolean(currentPreview);
  const label = kind === "icon" ? "Icon" : "Logo";
  const maxBytes = kind === "icon" ? RESIZE_IMAGE_MAX_BYTES : LOGO_MAX_BYTES;
  const uploadErrorLabel = `Could not upload ${label.toLowerCase()}. Try again.`;

  async function uploadBrandingImage(file: File) {
    const uploadFileResult =
      kind === "icon" ? await runClientEffect(resizeImage(file)) : Result.succeed(file);

    if (Result.isFailure(uploadFileResult)) {
      const { failure } = uploadFileResult;

      if (failure.reason === "Canvas") throw failure;

      if (failure.reason === "Encode")
        return { ok: false, message: uploadErrorLabel, cause: failure } as const;

      return {
        ok: false,
        message: imageResizeFailureMessage(failure.operation, failure.reason),
      } as const;
    }

    const result = await runClientEffect(
      uploadFileWithWorkflow(uploadFileResult.success, {
        prepare: () =>
          uploadStep("prepare", () => generateUploadUrl({ field: kind })).pipe(
            Effect.map((values) => ({ uploadUrl: values.uploadUrl, context: values })),
          ),
        commit: ({ storageId, context }) =>
          uploadStep("commit", () =>
            registerBrandingStorage({ uploadId: context.uploadId, field: kind, storageId }),
          ).pipe(
            Effect.andThen(
              uploadStep("commit", () =>
                updateBranding(
                  kind === "icon" ? { iconStorageId: storageId } : { logoStorageId: storageId },
                ),
              ),
            ),
          ),
        cleanup: async ({ storageId }) => {
          await cleanupUpload({ storageId });
        },
      }),
    );

    if (Result.isFailure(result)) {
      if (isUploadUnreachable(result.failure))
        return { ok: false, message: CONNECTION_FAILED_MESSAGE } as const;

      const cause = uploadFailureCause(result.failure);

      return { ok: false, message: getUserErrorMessage(cause, uploadErrorLabel), cause } as const;
    }
  }

  function removeBrandingImage() {
    return kind === "icon" ? removeIcon() : removeLogo();
  }

  return (
    <SettingsRow
      label={label}
      control="image"
      leading={
        <ImageThumbnail
          src={currentPreview?.url}
          alt={currentPreview?.alt ?? label}
          aspect={kind === "icon" ? "square" : "wide"}
        />
      }
    >
      <AutoSaveImage
        hasImage={hasImage}
        maxBytes={maxBytes}
        disabled={disabled}
        onUpload={uploadBrandingImage}
        onRemove={removeBrandingImage}
        uploadErrorLabel={uploadErrorLabel}
        removeErrorLabel={`Could not remove ${label.toLowerCase()}. Try again.`}
        uploadAriaLabel={`Upload organisation ${label.toLowerCase()}`}
      />
    </SettingsRow>
  );
}
