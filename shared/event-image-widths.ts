const EVENT_IMAGE_WIDTHS = [480, 960, 1440];

/** Largest permitted Event image variant width, in pixels. */
export const EVENT_IMAGE_MAX_WIDTH = Math.max(...EVENT_IMAGE_WIDTHS);

/** Maximum stored variants for one Event image, derived from the width presets. */
export const EVENT_IMAGE_MAX_VARIANTS = EVENT_IMAGE_WIDTHS.length;

/** Pixel height ceiling for generated Event image variants, including portrait images. */
export const EVENT_IMAGE_MAX_HEIGHT = 2160;

/** Returns ascending preset widths in pixels, capping each at `maxWidth` and removing duplicates. */
export function eventImageWidths(maxWidth: number): number[] {
  return [...new Set(EVENT_IMAGE_WIDTHS.map((width) => Math.min(width, maxWidth)))];
}

/** Computes variant dimensions in pixels without upscaling, preserving aspect ratio subject to rounding and the height cap. */
export function eventImageSizes(width: number, height: number) {
  const maxWidth = Math.max(
    1,
    Math.floor(Math.min(width, (width * EVENT_IMAGE_MAX_HEIGHT) / height)),
  );

  return eventImageWidths(maxWidth).map((outputWidth) => ({
    width: outputWidth,
    height: Math.min(
      EVENT_IMAGE_MAX_HEIGHT,
      Math.max(1, Math.round((height * outputWidth) / width)),
    ),
  }));
}
