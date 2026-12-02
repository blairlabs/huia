const EVENT_IMAGE_WIDTHS = [480, 960, 1440];

export const EVENT_IMAGE_MAX_WIDTH = Math.max(...EVENT_IMAGE_WIDTHS);
export const EVENT_IMAGE_MAX_VARIANTS = EVENT_IMAGE_WIDTHS.length;
export const EVENT_IMAGE_MAX_HEIGHT = 2160;
export const EVENT_IMAGE_MAX_DECODED_PIXELS = 24_000_000;

export function eventImageWidths(maxWidth: number): number[] {
  return [...new Set(EVENT_IMAGE_WIDTHS.map((width) => Math.min(width, maxWidth)))];
}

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
