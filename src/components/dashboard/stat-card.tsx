import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LineSkeleton } from "@/components/line-skeleton";

export function StatCard({
  label,
  value,
  loading = false,
}: {
  label: string;
  value?: string | number;
  loading?: boolean;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        {loading ? (
          <LineSkeleton className="text-3xl font-semibold tabular-nums w-16" />
        ) : (
          <p className="text-3xl font-semibold tabular-nums">{value}</p>
        )}
      </CardContent>
    </Card>
  );
}
