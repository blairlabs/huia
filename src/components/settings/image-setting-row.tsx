import { Row } from "@/components/layout";
import { PendingLabel } from "@/components/pending-label";
import type { ReactNode } from "react";
import { ImageIcon } from "lucide-react";
import { Text } from "@/components/text";
import { Button } from "@/components/ui/button";
import { UploadButton } from "@/components/ui/upload";
import { cn } from "@/lib/utils";

const IMAGE_ACCEPT = "image/webp,image/png,image/jpeg";

export function ImageThumbnail({
  src,
  alt,
  aspect,
}: {
  src?: string | null;
  alt: string;
  aspect: "square" | "wide";
}) {
  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted text-muted-foreground",
        aspect === "square" ? "size-10" : "h-10 w-16",
      )}
    >
      {src ? (
        <img src={src} alt={alt} className="size-full object-cover" />
      ) : (
        <ImageIcon className="size-4" aria-hidden="true" />
      )}
    </div>
  );
}

export function ImageSettingRow({
  label,
  description,
  preview,
  hasImage,
  maxBytes,
  uploading,
  removing,
  disabled,
  onUpload,
  onRemove,
  uploadAriaLabel,
}: {
  label: string;
  description?: ReactNode;
  preview: ReactNode;
  hasImage: boolean;
  maxBytes: number;
  uploading: boolean;
  removing: boolean;
  disabled?: boolean;
  onUpload: (files: File[]) => Promise<void>;
  onRemove: () => Promise<void>;
  uploadAriaLabel: string;
}) {
  return (
    <div className="flex items-start justify-between gap-3.5 px-4 py-3.5 sm:items-center sm:gap-6">
      <Row className="min-w-0 gap-3.5">
        {preview}
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="font-medium text-base/4.5 sm:text-sm/4">{label}</span>
          {description ? <Text variant="caption">{description}</Text> : null}
        </div>
      </Row>
      <div className="flex shrink-0 items-start gap-2">
        {hasImage ? (
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled || removing || uploading}
            onClick={() => void onRemove()}
          >
            <PendingLabel pending={removing} label="Remove" pendingLabel="Removing…" />
          </Button>
        ) : null}
        <UploadButton
          accept={IMAGE_ACCEPT}
          maxBytes={maxBytes}
          busy={uploading}
          disabled={disabled || removing}
          onUpload={onUpload}
          aria-label={uploadAriaLabel}
          className="items-end"
        >
          {hasImage ? "Replace" : "Upload"}
        </UploadButton>
      </div>
    </div>
  );
}
