import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { LOGO_MAX_BYTES } from "@/shared/limits";
import type { CurrentPreview } from "@/components/ui/upload";
import { ImageThumbnail } from "@/components/image-thumbnail";
import { AutoSaveImage } from "@/components/settings/auto-save-controls";
import { SettingsRow } from "@/components/settings/settings-layout";
import { uploadFileWithWorkflow } from "@/lib/upload-workflow";
import { RESIZE_IMAGE_MAX_BYTES, resizeImage } from "@/lib/resize-image";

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

  async function uploadBrandingImage(file: File) {
    const uploadFile = kind === "icon" ? await resizeImage(file) : file;
    await uploadFileWithWorkflow(uploadFile, {
      prepare: async () => {
        const upload = await generateUploadUrl({ field: kind });

        return { uploadUrl: upload.uploadUrl, context: upload };
      },
      commit: async ({ storageId, context }) => {
        await registerBrandingStorage({
          uploadId: context.uploadId,
          field: kind,
          storageId,
        });
        await updateBranding(
          kind === "icon" ? { iconStorageId: storageId } : { logoStorageId: storageId },
        );
      },
      cleanup: async ({ storageId }) => {
        await cleanupUpload({ storageId });
      },
    });
  }

  function removeBrandingImage() {
    return kind === "icon" ? removeIcon() : removeLogo();
  }

  return (
    <SettingsRow
      label={label}
      control="compact"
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
        uploadErrorLabel={`Could not upload ${label.toLowerCase()}`}
        removeErrorLabel={`Could not remove ${label.toLowerCase()}`}
        uploadAriaLabel={`Upload organisation ${label.toLowerCase()}`}
      />
    </SettingsRow>
  );
}
