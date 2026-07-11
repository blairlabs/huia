import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";

export function EventListRow({
  name,
  meta,
  status,
  onSelect,
}: {
  name: string;
  meta: string;
  status: "draft" | "published";
  onSelect: () => void | Promise<void>;
}) {
  return (
    <Card
      className="cursor-pointer py-0 transition-colors hover:bg-muted/50"
      onClick={() => void onSelect()}
    >
      <CardContent className="flex items-center justify-between py-4">
        <Stack gap={1}>
          <span className="font-medium">{name}</span>
          <Text variant="muted">{meta}</Text>
        </Stack>
        <Badge variant={status === "published" ? "default" : "secondary"}>{status}</Badge>
      </CardContent>
    </Card>
  );
}
