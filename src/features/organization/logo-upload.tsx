import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { LOGO_MAX_BYTES } from "@/shared/limits";
import type { CurrentPreview } from "@/components/ui/upload";
import { ImageSettingRow, ImageThumbnail } from "@/components/settings/image-setting-row";
import { uploadFileWithWorkflow } from "@/lib/upload-workflow";
import { resizeImage } from "@/lib/resize-image";
import { useImageSlot } from "@/hooks/use-image-slot";

type OrgImageKind = Doc<"orgBrandingUploads">["field"];

const ICON_SOURCE_MAX_BYTES = 5 * 1024 * 1024;

async function iconFileForUpload(file: File): Promise<File> {
  const resized = await resizeImage(file);
  const stem = file.name.replace(/\.[^.]*$/, "") || "icon";
  const extension = resized.type === "image/png" ? "png" : "webp";

  return new File([resized], `${stem}.${extension}`, {
    type: resized.type,
    lastModified: Date.now(),
  });
}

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
  const maxBytes = kind === "icon" ? ICON_SOURCE_MAX_BYTES : LOGO_MAX_BYTES;

  const { uploading, removing, handleFiles, handleRemove } = useImageSlot({
    upload: async (file) => {
      const uploadFile = kind === "icon" ? await iconFileForUpload(file) : file;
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
    },
    remove: async () => {
      if (kind === "icon") await removeIcon();
      else await removeLogo();
    },
    messages: {
      uploaded: `${label} updated`,
      uploadFailed: `Could not upload ${label.toLowerCase()}`,
      removed: `${label} removed`,
      removeFailed: `Could not remove ${label.toLowerCase()}`,
    },
  });

  return (
    <ImageSettingRow
      label={label}
      preview={
        <ImageThumbnail
          src={currentPreview?.url}
          alt={currentPreview?.alt ?? label}
          aspect={kind === "icon" ? "square" : "wide"}
        />
      }
      hasImage={hasImage}
      maxBytes={maxBytes}
      uploading={uploading}
      removing={removing}
      disabled={disabled}
      onUpload={handleFiles}
      onRemove={handleRemove}
      uploadAriaLabel={`Upload organisation ${label.toLowerCase()}`}
    />
  );
}
