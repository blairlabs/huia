import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";
import type { PointerEvent } from "react";
import { Stack } from "@/components/layout";
import { cn } from "@/lib/utils";

export interface Feature {
  title: string;
  body: string;
  icon: IconSvgElement;
  accent: string;
}

function trackDitherCursor(event: PointerEvent<HTMLDivElement>) {
  const bounds = event.currentTarget.getBoundingClientRect();
  event.currentTarget.style.setProperty("--dither-x", `${event.clientX - bounds.left}px`);
  event.currentTarget.style.setProperty("--dither-y", `${event.clientY - bounds.top}px`);
}

const ditherDots =
  "pointer-events-none absolute inset-0 bg-[radial-gradient(circle,color-mix(in_oklab,var(--feature-accent)_75%,transparent)_1px,transparent_1.25px)] [background-size:8px_8px]";

export function Features({ features }: { features: Feature[] }) {
  return (
    <div className="grid gap-6 pb-20 sm:grid-cols-2">
      {features.map(({ title, body, icon, accent }) => (
        <Stack
          key={title}
          gap={2}
          className={cn(
            "min-h-52 overflow-hidden rounded-xl bg-card p-6 ring-1 ring-foreground/10 shadow-sm",
            accent,
          )}
        >
          <div
            aria-hidden
            className="group/dither relative -mx-6 -mt-6 mb-2 h-20 bg-[linear-gradient(to_bottom,transparent_25%,var(--color-card))] [background-color:color-mix(in_oklab,var(--feature-accent)_10%,transparent)]"
            onPointerMove={trackDitherCursor}
          >
            <span
              className={cn(
                ditherDots,
                "opacity-35 [mask-image:linear-gradient(to_bottom,black_25%,transparent)]",
              )}
            />
            <span
              className={cn(
                ditherDots,
                "opacity-0 transition-opacity duration-[250ms] group-hover/dither:opacity-80 [mask-composite:intersect] [mask-image:radial-gradient(circle_56px_at_var(--dither-x,50%)_var(--dither-y,50%),black,transparent),linear-gradient(to_bottom,black_25%,transparent)] motion-reduce:transition-none",
              )}
            />
          </div>
          <span
            aria-hidden
            className="flex size-10 items-center justify-center rounded-lg bg-[color-mix(in_oklab,var(--feature-accent)_10%,transparent)] text-[var(--feature-accent)]"
          >
            <HugeiconsIcon icon={icon} size={18} />
          </span>
          <h3 className="mt-1 font-medium">{title}</h3>
          <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
        </Stack>
      ))}
    </div>
  );
}
