import { Stack } from "@/components/primitives.tsx";

export interface Feature {
  title: string;
  body: string;
}

export function Features({ features }: { features: Feature[] }) {
  return (
    <div className="grid gap-6 pb-24 sm:grid-cols-2">
      {features.map(({ title, body }) => (
        <Stack key={title} gap={1} className="rounded-xl border p-6">
          <h3 className="font-medium">{title}</h3>
          <p className="text-sm text-muted-foreground">{body}</p>
        </Stack>
      ))}
    </div>
  );
}
