import { useMutation } from "convex/react";
import { Effect, Result } from "effect";
import { toast, toastError } from "@/lib/toast";
import { closestCenter } from "@dnd-kit/core";
import type { DragEndEvent } from "@dnd-kit/core";
import { SortableContext, useSortable, horizontalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS, useCombinedRefs } from "@dnd-kit/utilities";
import { ImagePlusIcon, XIcon } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { SPONSOR_LOGO_MAX_BYTES } from "@/shared/limits";
import { UploadButton } from "@/components/ui/upload";
import { Row, Stack } from "@/components/layout";
import { SortableRoot } from "@/components/sortable-root";
import { Text } from "@/components/text";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { reorderByDragEvent } from "@/lib/dnd-reorder";
import type { SponsorLogo } from "@/features/badges/badges-form-props";
import { CONNECTION_FAILED_MESSAGE } from "@/lib/connection";
import { getUserErrorMessage } from "@/lib/errors";
import { isUploadUnreachable } from "@/lib/upload-storage";
import { uploadFailureCause, uploadFilesSequentially, uploadStep } from "@/lib/upload-workflow";
import { runClientEffect } from "@/lib/run-client-effect";

function sponsorLogoCount(count: number) {
  return `${count} sponsor ${count === 1 ? "logo" : "logos"}`;
}

function SortableSponsorLogo({ logo, onRemove }: { logo: SponsorLogo; onRemove: () => void }) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: logo.storageId });

  /** With the tile as the activator, the keyboard sensor ignores keys pressed on the Remove button inside it. */
  const tileRef = useCombinedRefs(setNodeRef, setActivatorNodeRef);

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={tileRef}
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
      <Button
        variant="outline"
        size="icon-xs"
        onClick={(e) => {
          e.stopPropagation();
          onRemove();
        }}
        aria-label="Remove sponsor logo"
        className="absolute -top-2 -right-2 rounded-full before:rounded-full"
      >
        <XIcon />
      </Button>
    </div>
  );
}

/**
 * Manages Sponsor logo uploads, drag reordering, and removal for an Event Badge Template, disabling uploads until the template is saved.
 */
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
  const generateUploadUrl = useMutation(api.badges.generateSponsorUploadUrl);
  const registerSponsorLogoStorage = useMutation(api.badges.registerSponsorLogoStorage);
  const addSponsorLogo = useMutation(api.badges.addSponsorLogo);
  const cleanupSponsorLogoUpload = useMutation(api.badges.cleanupSponsorLogoUpload);
  const removeSponsorLogo = useMutation(api.badges.removeSponsorLogo);

  const reorderSponsorLogos = useMutation(api.badges.reorderSponsorLogos).withOptimisticUpdate(
    (localStore, { eventId: id, storageIds }) => {
      const current = localStore.getQuery(api.badges.getTemplate, { eventId: id });

      if (!current) return;
      const byId = new Map(current.sponsorLogos.map((logo) => [logo.storageId, logo]));

      const reordered = storageIds.map((storageId, order) => {
        const logo = byId.get(storageId);

        return logo ? { ...logo, order } : null;
      });

      if (reordered.some((logo) => logo === null)) return;

      if (reordered.length !== current.sponsorLogos.length) return;

      const sponsorLogos = reordered.filter(
        (logo): logo is NonNullable<typeof logo> => logo !== null,
      );

      localStore.setQuery(api.badges.getTemplate, { eventId: id }, { ...current, sponsorLogos });
    },
  );

  async function handleFiles(files: File[]) {
    const fallback =
      files.length === 1
        ? "Could not add sponsor logo. Try again."
        : "Could not add sponsor logos. Check which were added, then add the rest again.";

    try {
      const result = await runClientEffect(
        uploadFilesSequentially(files, {
          prepare: () =>
            uploadStep("prepare", () => generateUploadUrl({ eventId })).pipe(
              Effect.map((values) => ({ uploadUrl: values.uploadUrl, context: values })),
            ),
          commit: ({ storageId, context }) =>
            uploadStep("commit", () =>
              registerSponsorLogoStorage({ eventId, storageId, uploadId: context.uploadId }),
            ).pipe(
              Effect.andThen(
                uploadStep("commit", () =>
                  addSponsorLogo({ eventId, storageId, uploadId: context.uploadId }),
                ),
              ),
            ),
          cleanup: async ({ storageId, context }) => {
            await cleanupSponsorLogoUpload({ eventId, storageId, uploadId: context.uploadId });
          },
        }),
      );

      if (Result.isFailure(result)) {
        const { failure } = result;

        if (failure.partialResults.length > 0) {
          const notAddedCount = files.length - failure.partialResults.length;
          toast.error(
            `${sponsorLogoCount(failure.partialResults.length)} added; ${sponsorLogoCount(notAddedCount)} not added`,
            isUploadUnreachable(failure.cause)
              ? "Couldn't reach Huia. Check your connection, then add only the logos that were not added."
              : getUserErrorMessage(
                  uploadFailureCause(failure.cause),
                  "Add the sponsor logos that were not added again.",
                ),
          );

          return;
        }

        if (isUploadUnreachable(failure.cause)) toast.error(CONNECTION_FAILED_MESSAGE);
        else toastError(uploadFailureCause(failure.cause), fallback);

        return;
      }

      const results = result.success;
      toast.success(
        results.length === 1 ? "Sponsor logo added" : `${sponsorLogoCount(results.length)} added`,
      );
    } catch {
      toast.error(fallback);
    }
  }

  async function handleRemove(storageId: Id<"_storage">) {
    try {
      await removeSponsorLogo({ eventId, storageId });
    } catch (cause) {
      toastError(cause, "Could not remove sponsor logo. Try again.");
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
    } catch (cause) {
      toastError(cause, "Could not reorder sponsor logos. Try again.");
    }
  }

  return (
    <Stack gap={4}>
      {templateSaved ? null : (
        <Text variant="muted">Save the template before adding sponsor logos.</Text>
      )}
      <SortableRoot collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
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
            <UploadButton
              accept="image/webp,image/png,image/jpeg"
              maxBytes={SPONSOR_LOGO_MAX_BYTES}
              multiple
              disabled={!templateSaved}
              onUpload={handleFiles}
              size="icon-lg"
              buttonClassName="size-16"
              aria-labelledby={labelledBy}
            >
              <ImagePlusIcon />
            </UploadButton>
          </Row>
        </SortableContext>
      </SortableRoot>
    </Stack>
  );
}
