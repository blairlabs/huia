import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DeleteOrganisationDialog } from "@/components/dashboard/delete-organisation-dialog";

export function OrgDangerZoneCard({
  orgId,
  onDeleted,
}: {
  orgId: Id<"organizations">;
  onDeleted: () => void;
}) {
  return (
    <Card className="border-destructive/40">
      <CardHeader>
        <CardTitle className="text-destructive">Danger zone</CardTitle>
      </CardHeader>
      <CardContent>
        <DeleteOrganisationDialog orgId={orgId} onDeleted={onDeleted}>
          <Button variant="destructive">Delete organisation</Button>
        </DeleteOrganisationDialog>
      </CardContent>
    </Card>
  );
}
