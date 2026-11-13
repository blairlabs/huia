import { useState } from "react";
import { useMutation } from "convex/react";
import { toast, toastError } from "@/lib/toast";
import { api } from "@/convex/_generated/api";
import { LOGO_MAX_BYTES } from "@/shared/limits";
import type { CurrentPreview } from "@/components/ui/upload";
import { ImageSettingRow, ImageThumbnail } from "@/components/settings/image-setting-row";
import { uploadFileWithWorkflow } from "@/lib/upload-workflow";
import { resizeImage } from "@/lib/resize-image";

type OrgImageKind = "icon" | "logo";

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
  description,
  currentPreview,
  disabled,
}: {
  kind: OrgImageKind;
  description: string;
  currentPreview?: CurrentPreview | null;
  disabled?: boolean;
}) {
  const [removing, setRemoving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const generateUploadUrl = useMutation(api.organizations.generateBrandingUploadUrl);
  const registerBrandingStorage = useMutation(api.organizations.registerBrandingStorage);
  const updateBranding = useMutation(api.organizations.updateBranding);
  const cleanupUpload = useMutation(api.organizations.cleanupBrandingUpload);
  const removeIcon = useMutation(api.organizations.removeIcon);
  const removeLogo = useMutation(api.organizations.removeLogo);
  const hasImage = Boolean(currentPreview);
  const label = kind === "icon" ? "Icon" : "Logo";
  const maxBytes = kind === "icon" ? ICON_SOURCE_MAX_BYTES : LOGO_MAX_BYTES;

  async function handleFiles(files: File[]) {
    const file = files[0];

    if (!file) return;
    setUploading(true);

    try {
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
      toast.success(`${label} updated`);
    } catch (err) {
      toastError(err, `Could not upload ${label.toLowerCase()}`);
    } finally {
      setUploading(false);
    }
  }

  async function handleRemove() {
    setRemoving(true);

    try {
      if (kind === "icon") await removeIcon();
      else await removeLogo();
      toast.success(`${label} removed`);
    } catch (err) {
      toastError(err, `Could not remove ${label.toLowerCase()}`);
    } finally {
      setRemoving(false);
    }
  }

  return (
    <ImageSettingRow
      label={label}
      description={description}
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
