import { useRef } from "react";
import type { PointerEvent, ReactNode } from "react";
import { cssVars } from "@/lib/css-vars";
import { tiltFromPointer } from "@/lib/tilt";
import { cn } from "@/lib/utils";

const CAN_TILT = "(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)";

/** Interactive card container that tilts toward the mouse pointer and tracks a spotlight via CSS variables when hover, fine pointer, and motion preferences allow. */
export function TiltCard({
  children,
  className,
  limitDeg = 8,
  perspective = 1000,
}: {
  children: ReactNode;
  className?: string;
  limitDeg?: number;
  perspective?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const frame = useRef(0);

  function schedule(update: (el: HTMLDivElement) => void) {
    const el = ref.current;

    if (!el) return;

    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => update(el));
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse" || !window.matchMedia(CAN_TILT).matches) return;

    const tilt = tiltFromPointer(
      { x: event.clientX, y: event.clientY },
      event.currentTarget.getBoundingClientRect(),
      limitDeg,
    );

    schedule((el) => {
      el.dataset.tilt = "tilting";
      el.style.setProperty("--tilt-x", `${tilt.rotateX}deg`);
      el.style.setProperty("--tilt-y", `${tilt.rotateY}deg`);
      el.style.setProperty("--tilt-spot-x", `${tilt.spotX}%`);
      el.style.setProperty("--tilt-spot-y", `${tilt.spotY}%`);
    });
  }

  function handlePointerLeave() {
    schedule((el) => {
      el.dataset.tilt = "resting";
    });
  }

  return (
    <div
      ref={ref}
      data-tilt="resting"
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onPointerCancel={handlePointerLeave}
      style={cssVars({ "--tilt-perspective": `${perspective}px` })}
      className={cn("tilt-card", className)}
    >
      <div className="tilt-card-surface relative rounded-[inherit]">
        {children}
        <span aria-hidden className="tilt-card-spotlight" />
      </div>
    </div>
  );
}
