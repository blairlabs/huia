import { useEffect, useRef } from "react";
import type { CSSProperties } from "react";
import { createDitherFrame } from "@/components/dither-frame";
import { cn } from "@/lib/utils";
import { shouldNeverHappen } from "@/shared/defects";

const FRAME_MS = 50;
const PIXEL_SIZE = 3;

/** Resolves a CSS colour to one opaque pixel, in the byte order `ImageData` uses. */
function resolvePixel(color: string): number {
  const canvas = document.createElement("canvas");

  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d");

  if (!context) return 0;
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const { data } = context.getImageData(0, 0, 1, 1);

  data[3] = 255;
  const [pixel] = new Uint32Array(data.buffer);

  return pixel ?? shouldNeverHappen("Expected a 1x1 image to hold one pixel");
}

/** Animated 8x8 Bayer-dithered `<canvas>` background tinted by the element's computed CSS `color`, reacting to resize, theme class changes, and viewport visibility, and staying still if `prefers-reduced-motion` is set at mount. */
export function DitherField({
  className,
  style,
  focusX = 0.75,
  focusY = 0.85,
}: {
  className?: string;
  style?: CSSProperties;
  focusX?: number;
  focusY?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");

    if (!canvas || !context) return;
    let color = resolvePixel(getComputedStyle(canvas).color);
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let paint: ((time: number) => void) | null = null;
    let frame = 0;
    let lastDrawn = 0;
    let onScreen = true;

    /** Fits the canvas to its box, which clears it. Returns false if it already fits, leaving the picture alone. */
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(1, Math.ceil(rect.width / PIXEL_SIZE));
      const height = Math.max(1, Math.ceil(rect.height / PIXEL_SIZE));

      if (paint && canvas.width === width && canvas.height === height) return false;

      canvas.width = width;
      canvas.height = height;

      const image = context.createImageData(width, height);
      const pixels = new Uint32Array(image.data.buffer);
      const drawFrame = createDitherFrame({ width, height, focusX, focusY });

      paint = (time) => {
        drawFrame(pixels, color, time / 4000);
        context.putImageData(image, 0, 0);
      };

      return true;
    };

    const draw = (time: number) => paint?.(time);

    const loop = (time: number) => {
      if (onScreen && time - lastDrawn > FRAME_MS) {
        lastDrawn = time;
        draw(time);
      }

      frame = requestAnimationFrame(loop);
    };

    const resizeObserver = new ResizeObserver(() => {
      if (resize()) draw(performance.now());
    });

    const visibilityObserver = new IntersectionObserver((entries) => {
      onScreen =
        entries.at(-1)?.isIntersecting ??
        shouldNeverHappen("Expected IntersectionObserver to report an entry");
    });

    const themeObserver = new MutationObserver(() => {
      color = resolvePixel(getComputedStyle(canvas).color);
      draw(performance.now());
    });

    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    resizeObserver.observe(canvas);
    visibilityObserver.observe(canvas);
    resize();
    draw(0);

    if (!reduceMotion) frame = requestAnimationFrame(loop);

    return () => {
      resizeObserver.disconnect();
      themeObserver.disconnect();
      visibilityObserver.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [focusX, focusY]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-0 size-full [image-rendering:pixelated]",
        className,
      )}
      style={style}
    />
  );
}
