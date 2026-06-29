import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  horizontalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon, ImageAdd02Icon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { cn } from "@/lib/utils";
import { reorderByDragEvent } from "@/lib/dnd-reorder";
import { toastError } from "@/lib/toast";
import { uploadImage } from "@/lib/upload-image";

type SponsorLogo = { storageId: Id<"_storage">; order: number; url: string };

function SortableSponsorLogo({ logo, onRemove }: { logo: SponsorLogo; onRemove: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: logo.storageId,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        "group relative size-16 cursor-grab rounded-lg border bg-muted/30 touch-none active:cursor-grabbing",
        isDragging && "z-10 shadow-lg",
      )}
      {...attributes}
      {...listeners}
    >
      <img
        src={logo.url}
        alt="Sponsor logo"
        className="size-full rounded-lg object-contain p-1"
        draggable={false}
      />
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onRemove();
        }}
        aria-label="Remove sponsor logo"
        className="absolute -top-2 -right-2 flex size-5 items-center justify-center rounded-full border bg-background text-muted-foreground shadow-sm transition-colors hover:text-foreground"
      >
        <HugeiconsIcon icon={Cancel01Icon} size={12} />
      </button>
    </div>
  );
}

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
  const registerSponsorLogoStorage = useMutation(api.printables.registerSponsorLogoStorage);
  const addSponsorLogo = useMutation(api.printables.addSponsorLogo);
  const cleanupSponsorLogoUpload = useMutation(api.printables.cleanupSponsorLogoUpload);
  const removeSponsorLogo = useMutation(api.printables.removeSponsorLogo);
  const reorderSponsorLogos = useMutation(api.printables.reorderSponsorLogos).withOptimisticUpdate(
    (localStore, { eventId: id, storageIds }) => {
      const current = localStore.getQuery(api.printables.getTemplate, { eventId: id });
      if (!current) return;
      const byId = new Map(current.sponsorLogos.map((logo) => [logo.storageId, logo]));
      const reordered = storageIds.map((storageId, order) => {
        const logo = byId.get(storageId);
        return logo ? { ...logo, order } : null;
      });
      // Stale cache in either direction: a storageId is missing from the
      // authoritative set, or the cache holds an extra logo absent from
      // storageIds (e.g. one added between render and drop). Bail rather than
      // write gapped order values or drop a logo; the server result reconciles.
      if (reordered.some((logo) => logo === null)) return;
      if (reordered.length !== current.sponsorLogos.length) return;
      const sponsorLogos = reordered.filter(
        (logo): logo is NonNullable<typeof logo> => logo !== null,
      );
      localStore.setQuery(
        api.printables.getTemplate,
        { eventId: id },
        { ...current, sponsorLogos },
      );
    },
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  async function handleFile(file: File) {
    setUploading(true);
    try {
      const upload = await generateUploadUrl({ eventId });
      await uploadImage(
        file,
        () => Promise.resolve(upload.uploadUrl),
        async (storageId) => {
          await registerSponsorLogoStorage({ eventId, storageId, uploadId: upload.uploadId });
          await addSponsorLogo({ eventId, storageId, uploadId: upload.uploadId });
        },
        (storageId) => cleanupSponsorLogoUpload({ eventId, storageId, uploadId: upload.uploadId }),
      );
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

  async function handleDragEnd(event: DragEndEvent) {
    const reordered = reorderByDragEvent(logos, event, (logo) => logo.storageId);
    if (!reordered) return;
    try {
      await reorderSponsorLogos({
        eventId,
        storageIds: reordered.map((item) => item.storageId),
      });
    } catch (err) {
      toastError(err, "Could not reorder sponsor logos");
    }
  }

  return (
    <Stack gap={4}>
      {!templateSaved ? (
        <Text variant="muted">Save the template before adding sponsor logos.</Text>
      ) : null}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext
          items={logos.map((logo) => logo.storageId)}
          strategy={horizontalListSortingStrategy}
        >
          <Row gap={2} className="flex-wrap">
            {logos.map((logo) => (
              <SortableSponsorLogo
                key={logo.storageId}
                logo={logo}
                onRemove={() => handleRemove(logo.storageId)}
              />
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
        </SortableContext>
      </DndContext>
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
