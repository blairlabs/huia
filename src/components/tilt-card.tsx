import { useRef, type PointerEvent, type ReactNode } from "react";
import { cssVars } from "@/lib/css-vars";
import { tiltFromPointer } from "@/lib/tilt";
import { cn } from "@/lib/utils";

const CAN_TILT = "(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)";

export function TiltCard({
  children,
  className,
  limitDeg = 8,
  scale = 1.02,
  perspective = 1000,
}: {
  children: ReactNode;
  className?: string;
  limitDeg?: number;
  scale?: number;
  perspective?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const frame = useRef(0);

  function apply(state: "tilting" | "resting", vars: Record<`--${string}`, string>) {
    const el = ref.current;

    if (!el) return;

    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      el.dataset.tilt = state;

      for (const [name, value] of Object.entries(vars)) el.style.setProperty(name, value);
    });
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse" || !window.matchMedia(CAN_TILT).matches) return;

    const tilt = tiltFromPointer(
      { x: event.clientX, y: event.clientY },
      event.currentTarget.getBoundingClientRect(),
      limitDeg,
    );

    apply("tilting", {
      "--tilt-x": `${tilt.rotateX}deg`,
      "--tilt-y": `${tilt.rotateY}deg`,
      "--tilt-scale": String(scale),
      "--tilt-spot-x": `${tilt.spotX}%`,
      "--tilt-spot-y": `${tilt.spotY}%`,
    });
  }

  function handlePointerLeave() {
    apply("resting", { "--tilt-x": "0deg", "--tilt-y": "0deg", "--tilt-scale": "1" });
  }

  return (
    <div
      ref={ref}
      data-tilt="resting"
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onPointerCancel={handlePointerLeave}
      style={cssVars({ "--tilt-perspective": `${perspective}px` })}
      className={cn("tilt-card relative", className)}
    >
      {children}
      <span aria-hidden className="tilt-card-spotlight" />
    </div>
  );
}
