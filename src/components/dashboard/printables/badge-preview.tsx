import { useEffect, useMemo, useRef, useState } from "react";
import { usePDF } from "@react-pdf/renderer";
import { Spinner } from "@/components/ui/spinner";
import { Text } from "@/components/text";
import { renderPdfFirstPageDataUrl } from "@/lib/render-pdf-page";
import { BadgePreviewDocument } from "./badge-document";
import { badgeLinesKey } from "./utils";
import { isBadgeSizeValid } from "./types";
import type { BadgeBranding, BadgeConfig, BadgeParticipant } from "./types";

type BadgePreviewProps = {
  participant: BadgeParticipant;
  branding: BadgeBranding;
  config: BadgeConfig;
};

const PREVIEW_MAX_WIDTH_PX = 384;

// fallow-ignore-next-line complexity
function BadgePreviewRenderer({ participant, branding, config }: BadgePreviewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const document = useMemo(
    () => <BadgePreviewDocument participant={participant} branding={branding} config={config} />,
    [participant, branding, config],
  );

  const [instance, updateInstance] = usePDF({ document });
  const [debounced, setDebounced] = useState(document);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [rasterError, setRasterError] = useState(false);
  const [containerWidthPx, setContainerWidthPx] = useState(PREVIEW_MAX_WIDTH_PX);

  // Out-of-bounds dimensions yield a 0×0 (or absurdly large) PDF page that
  // crashes the renderer, so freeze the preview on the last valid size while the
  // user types an invalid value.
  const valid = isBadgeSizeValid(config);
  const aspectRatio = config.badgeWidthMm / config.badgeHeightMm;
  const [renderedAspect, setRenderedAspect] = useState(aspectRatio);

  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;

    const observer = new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width;
      if (width > 0) setContainerWidthPx(width);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Debounce regeneration so dragging sliders / typing doesn't thrash the
  // renderer; the preview is the real PDF engine so it matches the export.
  useEffect(() => {
    if (!valid) return;
    const timer = window.setTimeout(() => {
      setDebounced(document);
      setRenderedAspect(aspectRatio);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [document, valid, aspectRatio]);

  useEffect(() => {
    updateInstance(debounced);
  }, [debounced, updateInstance]);

  useEffect(() => {
    const pdfUrl = instance.url;
    if (!pdfUrl || instance.loading) {
      setPreviewImageUrl(null);
      return;
    }

    const controller = new AbortController();
    setRasterError(false);
    setPreviewImageUrl(null);

    void renderPdfFirstPageDataUrl(pdfUrl, containerWidthPx, controller.signal)
      .then((dataUrl) => {
        if (!controller.signal.aborted) setPreviewImageUrl(dataUrl);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (!controller.signal.aborted) setRasterError(true);
      });

    return () => controller.abort();
  }, [instance.url, instance.loading, containerWidthPx]);

  const showSpinner = !previewImageUrl && !instance.error && !rasterError;
  const showError = instance.error || rasterError;

  return (
    <div className="flex justify-center">
      <div
        ref={containerRef}
        className="w-full max-w-sm overflow-hidden rounded-lg bg-white"
        style={{ aspectRatio: renderedAspect }}
      >
        {previewImageUrl ? (
          <img
            src={previewImageUrl}
            alt="Badge preview"
            draggable={false}
            className="block size-full select-none rounded-lg"
          />
        ) : (
          <div className="flex size-full items-center justify-center">
            {showError ? (
              <Text variant="muted">Could not render preview</Text>
            ) : showSpinner ? (
              <Spinner />
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}

export function BadgePreview(props: BadgePreviewProps) {
  // @react-pdf's updateContainer can leave stale text nodes when badge lines
  // reorder, so remount the renderer whenever line order/content changes.
  return <BadgePreviewRenderer key={badgeLinesKey(props.config.lines)} {...props} />;
}
