import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";
import { Stack } from "@/components/layout";

export interface Feature {
  title: string;
  body: string;
  icon: IconSvgElement;
}

export function Features({ features }: { features: Feature[] }) {
  return (
    <div className="grid gap-6 pb-24 sm:grid-cols-2">
      {features.map(({ title, body, icon }) => (
        <Stack key={title} gap={2} className="rounded-xl border p-6">
          <span
            aria-hidden
            className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary"
          >
            <HugeiconsIcon icon={icon} size={18} />
          </span>
          <h3 className="font-medium">{title}</h3>
          <p className="text-sm text-muted-foreground">{body}</p>
        </Stack>
      ))}
    </div>
  );
}
