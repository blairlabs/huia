const EVENT_BANNER_IMAGE_SIZES =
  "(min-width: 72rem) 44.5rem, (min-width: 64rem) calc(100vw - 27.5rem), calc(100vw - 3rem)";

/** Shows a Public Event's 16:9 banner at high fetch priority, or nothing when there is no image. */
export function PublicEventBanner({
  imageUrl,
  imageSrcSet,
}: {
  imageUrl: string | null;
  imageSrcSet: string | null;
}) {
  if (!imageUrl) return null;

  return (
    <div className="overflow-hidden rounded-2xl border bg-muted">
      <img
        sizes={imageSrcSet ? EVENT_BANNER_IMAGE_SIZES : undefined}
        srcSet={imageSrcSet ?? undefined}
        src={imageUrl}
        fetchPriority="high"
        alt=""
        className="aspect-[16/9] w-full object-cover"
      />
    </div>
  );
}
