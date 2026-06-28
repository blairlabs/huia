import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Row, Stack } from "@/components/layout";
import { Label } from "@/components/ui/label";
import { EntityAvatar } from "@/components/entity-avatar";
import { toastError } from "@/lib/toast";
import { uploadImage } from "@/lib/upload-image";
import { uploadIcon } from "@/lib/upload-icon";

type OrgImageKind = "icon" | "logo";

function ImagePreview({
  kind,
  uploading,
  seed,
  name,
  src,
}: {
  kind: OrgImageKind;
  uploading: boolean;
  seed: string;
  name: string;
  src?: string | null;
}) {
  if (uploading) {
    return (
      <span className="flex size-full items-center justify-center bg-muted">
        <Spinner />
      </span>
    );
  }
  if (kind === "icon") {
    return <EntityAvatar seed={seed} name={name} src={src} className="size-16 rounded-lg" />;
  }
  if (!src) {
    return (
      <span className="flex size-full items-center justify-center text-xs text-muted-foreground">
        No logo
      </span>
    );
  }
  return <img src={src} alt={`${name} logo`} className="size-full object-contain" />;
}

export function LogoUpload({
  kind,
  orgId,
  currentUrl,
  orgName,
  orgSeed,
  disabled,
}: {
  kind: OrgImageKind;
  orgId: Id<"organizations">;
  currentUrl?: string | null;
  orgName: string;
  orgSeed: string;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const generateUploadUrl = useMutation(api.organizations.generateBrandingUploadUrl);
  const registerBrandingStorage = useMutation(api.organizations.registerBrandingStorage);
  const updateBranding = useMutation(api.organizations.updateBranding);
  const cleanupUpload = useMutation(api.organizations.cleanupBrandingUpload);
  const removeIcon = useMutation(api.organizations.removeIcon);
  const removeLogo = useMutation(api.organizations.removeLogo);
  const hasImage = Boolean(currentUrl);
  const busy = disabled || uploading;
  const label = kind === "icon" ? "Icon" : "Logo";

  async function handleFile(file: File) {
    setUploading(true);
    try {
      const { uploadUrl, uploadId } = await generateUploadUrl({ orgId, field: kind });
      const commit = async (storageId: Id<"_storage">) => {
        await registerBrandingStorage({ orgId, uploadId, field: kind, storageId });
        await updateBranding({
          orgId,
          ...(kind === "icon" ? { iconStorageId: storageId } : { logoStorageId: storageId }),
        });
      };
      const rollback = (storageId: Id<"_storage">) => cleanupUpload({ orgId, storageId });
      const generateUrl = () => Promise.resolve(uploadUrl);

      if (kind === "icon") {
        await uploadIcon(file, generateUrl, commit, rollback);
      } else {
        await uploadImage(file, generateUrl, commit, rollback);
      }
      toast.success(`${label} updated`);
    } catch (err) {
      toastError(err, `Could not upload ${label.toLowerCase()}`);
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function handleRemove() {
    try {
      if (kind === "icon") await removeIcon({ orgId });
      else await removeLogo({ orgId });
      toast.success(`${label} removed`);
    } catch (err) {
      toastError(err, `Could not remove ${label.toLowerCase()}`);
    }
  }

  return (
    <Stack gap={2}>
      <Label>{label}</Label>
      <Row gap={4} className="items-center">
        <div
          className={
            kind === "icon"
              ? "relative size-16 shrink-0 overflow-hidden rounded-lg"
              : "relative h-16 w-36 shrink-0 overflow-hidden rounded-lg bg-white p-2 ring-1 ring-black/10"
          }
        >
          <ImagePreview
            kind={kind}
            uploading={uploading}
            seed={orgSeed}
            name={orgName}
            src={currentUrl}
          />
        </div>
        <Row gap={2}>
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            type="button"
          >
            {hasImage ? "Change" : "Upload"}
          </Button>
          {hasImage ? (
            <Button variant="ghost" size="sm" disabled={busy} onClick={handleRemove} type="button">
              Remove
            </Button>
          ) : null}
        </Row>
        <input
          ref={inputRef}
          type="file"
          aria-label={`Upload organisation ${label.toLowerCase()}`}
          accept="image/webp,image/png,image/jpeg"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
          }}
        />
      </Row>
    </Stack>
  );
}
