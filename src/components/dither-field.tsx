import { useEffect, useRef } from "react";
import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";
import { shouldNeverHappen } from "@/shared/defects";

const bayer8 = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28,
  52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7,
  39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
].map((value) => (value + 0.5) / 64);

const FRAME_MS = 50;

function resolveRgb(color: string): readonly [number, number, number] {
  const canvas = document.createElement("canvas");

  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d");

  if (!context) return [0, 0, 0];
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const pixel = new DataView(context.getImageData(0, 0, 1, 1).data.buffer);

  return [pixel.getUint8(0), pixel.getUint8(1), pixel.getUint8(2)];
}

/** Animated 8x8 Bayer-dithered `<canvas>` background tinted by the element's computed CSS `color`, reacting to resize, theme class changes, and viewport visibility, and staying still if `prefers-reduced-motion` is set at mount. */
export function DitherField({
  className,
  style,
  pixel = 3,
  focusX = 0.75,
  focusY = 0.85,
}: {
  className?: string;
  style?: CSSProperties;
  pixel?: number;
  focusX?: number;
  focusY?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");

    if (!canvas || !context) return;
    let [r, g, b] = resolveRgb(getComputedStyle(canvas).color);
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let image: ImageData | null = null;
    let frame = 0;
    let lastDrawn = 0;
    let onScreen = true;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();

      canvas.width = Math.max(1, Math.ceil(rect.width / pixel));
      canvas.height = Math.max(1, Math.ceil(rect.height / pixel));
      image = context.createImageData(canvas.width, canvas.height);
    };

    const draw = (time: number) => {
      if (!image) return;
      const { width, height, data } = image;
      const t = time / 4000;

      for (const [cell, threshold] of bayer8.entries()) {
        for (let y = cell >> 3; y < height; y += 8) {
          const ny = y / height;

          for (let x = cell & 7; x < width; x += 8) {
            const nx = x / width;

            const wave =
              Math.sin(nx * 5.2 + t) * 0.18 +
              Math.sin(ny * 7.1 - t * 1.3 + nx * 2.4) * 0.14 +
              Math.sin((nx + ny) * 3.3 + t * 0.7) * 0.12;

            const glow = 1 - Math.hypot(nx - focusX, (ny - focusY) * 1.4);
            const field = Math.max(0, Math.min(1, glow * 0.9 + wave + 0.08));
            const offset = (y * width + x) * 4;

            data[offset] = r;
            data[offset + 1] = g;
            data[offset + 2] = b;
            data[offset + 3] = field > threshold ? 255 : 0;
          }
        }
      }

      context.putImageData(image, 0, 0);
    };

    const loop = (time: number) => {
      if (onScreen && time - lastDrawn > FRAME_MS) {
        lastDrawn = time;
        draw(time);
      }

      frame = requestAnimationFrame(loop);
    };

    const resizeObserver = new ResizeObserver(() => {
      resize();
      draw(performance.now());
    });

    const visibilityObserver = new IntersectionObserver((entries) => {
      onScreen =
        entries.at(-1)?.isIntersecting ??
        shouldNeverHappen("Expected IntersectionObserver to report an entry");
    });

    const themeObserver = new MutationObserver(() => {
      [r, g, b] = resolveRgb(getComputedStyle(canvas).color);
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
  }, [pixel, focusX, focusY]);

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
