import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Cancel01Icon,
  ImageAdd02Icon,
} from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { toastError } from "@/lib/toast";
import { uploadImage } from "@/lib/upload-image";

type SponsorLogo = { storageId: Id<"_storage">; order: number; url: string };

export function SponsorLogos({
  eventId,
  logos,
  templateSaved,
  labelledBy,
}: {
  eventId: Id<"events">;
  logos: SponsorLogo[];
  templateSaved: boolean;
  labelledBy: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const generateUploadUrl = useMutation(api.printables.generateSponsorUploadUrl);
  const addSponsorLogo = useMutation(api.printables.addSponsorLogo);
  const removeSponsorLogo = useMutation(api.printables.removeSponsorLogo);
  const reorderSponsorLogos = useMutation(api.printables.reorderSponsorLogos);

  async function handleFile(file: File) {
    setUploading(true);
    try {
      const upload = await generateUploadUrl({ eventId });
      const storageId = await uploadImage(file, () => Promise.resolve(upload.uploadUrl));
      await addSponsorLogo({ eventId, storageId, uploadId: upload.uploadId });
      toast.success("Sponsor logo added");
    } catch (err) {
      toastError(err, "Could not add sponsor logo");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function handleRemove(storageId: Id<"_storage">) {
    try {
      await removeSponsorLogo({ eventId, storageId });
    } catch (err) {
      toastError(err, "Could not remove sponsor logo");
    }
  }

  async function moveLogo(index: number, direction: -1 | 1) {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= logos.length) return;
    const next = [...logos];
    const [logo] = next.splice(index, 1);
    next.splice(nextIndex, 0, logo);
    try {
      await reorderSponsorLogos({
        eventId,
        storageIds: next.map((item) => item.storageId),
      });
    } catch (err) {
      toastError(err, "Could not reorder sponsor logos");
    }
  }

  return (
    <Stack gap={2}>
      {!templateSaved ? (
        <Text variant="muted">Save the template before adding sponsor logos.</Text>
      ) : null}
      <Row gap={2} className="flex-wrap">
        {logos.map((logo, index) => (
          <div
            key={logo.storageId}
            className="group relative size-16 rounded-lg border bg-muted/30"
          >
            <img
              src={logo.url}
              alt="Sponsor logo"
              className="size-full rounded-lg object-contain p-1"
            />
            <button
              type="button"
              onClick={() => handleRemove(logo.storageId)}
              aria-label="Remove sponsor logo"
              className="absolute -top-2 -right-2 flex size-5 items-center justify-center rounded-full border bg-background text-muted-foreground shadow-sm transition-colors hover:text-foreground"
            >
              <HugeiconsIcon icon={Cancel01Icon} size={12} />
            </button>
            <div className="absolute inset-x-1 bottom-1 flex justify-between">
              <Button
                type="button"
                variant="secondary"
                size="icon-sm"
                className="size-6 shadow-sm"
                disabled={index === 0}
                onClick={() => moveLogo(index, -1)}
                aria-label="Move sponsor logo left"
              >
                <HugeiconsIcon icon={ArrowLeft01Icon} size={14} />
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="icon-sm"
                className="size-6 shadow-sm"
                disabled={index === logos.length - 1}
                onClick={() => moveLogo(index, 1)}
                aria-label="Move sponsor logo right"
              >
                <HugeiconsIcon icon={ArrowRight01Icon} size={14} />
              </Button>
            </div>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          size="icon-lg"
          className="size-16"
          disabled={!templateSaved || uploading}
          onClick={() => inputRef.current?.click()}
          aria-label="Add sponsor logo"
        >
          {uploading ? <Spinner /> : <HugeiconsIcon icon={ImageAdd02Icon} size={20} />}
        </Button>
      </Row>
      <input
        ref={inputRef}
        type="file"
        accept="image/webp,image/png,image/jpeg"
        className="hidden"
        aria-labelledby={labelledBy}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFile(file);
        }}
      />
    </Stack>
  );
}
