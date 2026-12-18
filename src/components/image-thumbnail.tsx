import { ImageIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** Thumbnail box in `"square"` or `"wide"` aspect ratio that renders `src` or a fallback icon when `src` is absent. */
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
