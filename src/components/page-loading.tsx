import { Spinner } from "@/components/ui/spinner";

/** Delayed-reveal loading indicator with a centred spinner and screen-reader `label` (defaults to `"Loading page"`). */
export function PageLoading({ label = "Loading page" }: { label?: string }) {
  return (
    <output className="delayed-reveal flex min-h-48 items-center justify-center">
      <Spinner aria-hidden className="size-4 text-muted-foreground motion-reduce:animate-none" />
      <span className="sr-only">{label}</span>
    </output>
  );
}
