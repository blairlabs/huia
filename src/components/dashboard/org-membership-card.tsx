import type { useOrg } from "@/lib/use-org";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { LeaveOrganisationDialog } from "@/components/dashboard/leave-organisation-dialog";

type Org = NonNullable<ReturnType<typeof useOrg>["org"]>;

export function OrgMembershipCard({
  org,
  isOwner,
  onLeft,
}: {
  org: Org;
  isOwner: boolean;
  onLeft: () => void;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Membership</CardTitle>
      </CardHeader>
      <CardContent>
        <Stack gap={3}>
          <Text variant="muted">
            {isOwner
              ? "Leave this organisation if you no longer need access. The only owner must transfer ownership or delete the organisation first."
              : "Leave this organisation if you no longer need access."}
          </Text>
          <div className="w-fit">
            <LeaveOrganisationDialog orgId={org._id} orgName={org.name} onLeft={onLeft}>
              <Button variant="outline">Leave organisation</Button>
            </LeaveOrganisationDialog>
          </div>
        </Stack>
      </CardContent>
    </Card>
  );
}
