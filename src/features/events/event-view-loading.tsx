import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { Spinner } from "@/components/ui/spinner";
import { useDelayedVisibility } from "@/hooks/use-delayed-visibility";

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
          <>
            <Spinner
              aria-hidden
              className="size-4 text-muted-foreground motion-reduce:animate-none"
            />
            <span className="sr-only">Loading {title}</span>
          </>
        ) : null}
      </output>
    </Stack>
  );
}
