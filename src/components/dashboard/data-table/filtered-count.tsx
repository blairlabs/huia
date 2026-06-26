import { Text } from "@/components/text";

export function FilteredCount({
  filteredCount,
  totalCount,
  noun,
}: {
  filteredCount: number;
  totalCount: number;
  noun: string;
}) {
  if (filteredCount === totalCount) return null;

  return (
    <Text variant="muted">
      Showing <span className="tabular-nums">{filteredCount}</span> of{" "}
      <span className="tabular-nums">{totalCount}</span> {noun}
    </Text>
  );
}
