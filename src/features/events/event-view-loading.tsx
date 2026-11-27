import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Spinner } from "@/components/ui/spinner";
import { delayedReveal, useDelayedVisibility } from "@/hooks/use-delayed-visibility";
import { cn } from "@/lib/utils";

export function EventViewLoading({ title, description }: { title: string; description?: string }) {
  const visible = useDelayedVisibility(true);

  return (
    <Stack gap={6}>
      <Stack gap={1}>
        <Text variant="title">{title}</Text>
        {description ? <Text variant="muted">{description}</Text> : null}
      </Stack>
      <output>
        {visible ? (
          <span className={cn("inline-flex items-center", delayedReveal)}>
            <Spinner
              aria-hidden
              className="size-4 text-muted-foreground motion-reduce:animate-none"
            />
            <span className="sr-only">Loading {title}</span>
          </span>
        ) : null}
      </output>
    </Stack>
  );
}
