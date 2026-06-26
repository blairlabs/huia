import { useEffect, useState } from "react";
import { createFileRoute, notFound, useNavigate } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { OrgSettingsSkeleton } from "@/components/dashboard/skeletons";
import { LogoUpload } from "@/components/dashboard/logo-upload";
import { DeleteOrganisationDialog } from "@/components/dashboard/delete-organisation-dialog";
import { LeaveOrganisationDialog } from "@/components/dashboard/leave-organisation-dialog";
import { StripeConnectCard } from "@/components/dashboard/stripe-connect-card";
import { toastError } from "@/lib/toast";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/$org/settings")({
  component: OrgSettings,
});

function OrgSettings() {
  const { org, isOwner } = useOrg();
  const update = useMutation(api.organizations.updateBranding);
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [accent, setAccent] = useState("#18181b");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (org) {
      setName(org.name);
      setAccent(org.accentColor ?? "#18181b");
    }
  }, [org]);

  const isLoading = org === undefined;
  const isNotFound = org === null;

  if (isLoading)
    return <OrgSettingsSkeleton showDanger={org === undefined || isOwner} showMembership />;
  if (isNotFound) throw notFound();

  const currentOrg = org;

  async function save() {
    setPending(true);
    try {
      await update({ orgId: currentOrg._id, name: name.trim(), accentColor: accent });
      toast.success("Settings saved");
    } catch (err) {
      toastError(err, "Could not save organisation settings");
    } finally {
      setPending(false);
    }
  }

  return (
    <Stack gap={6}>
      <Text variant="title">Settings</Text>
      <Card>
        <CardHeader>
          <CardTitle>Branding</CardTitle>
        </CardHeader>
        <CardContent>
          <Stack gap={4}>
            <Stack gap={2}>
              <Label htmlFor="org-name">Organisation name</Label>
              <Input
                id="org-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={!isOwner}
              />
            </Stack>
            <LogoUpload
              orgId={currentOrg._id}
              currentLogoUrl={currentOrg.logoUrl}
              orgName={currentOrg.name}
              orgSeed={currentOrg._id}
              disabled={!isOwner}
            />
            <Stack gap={2}>
              <Label htmlFor="accent">Accent colour</Label>
              <Row gap={2}>
                <input
                  id="accent"
                  type="color"
                  value={accent}
                  onChange={(e) => setAccent(e.target.value)}
                  disabled={!isOwner}
                  className="size-8 cursor-pointer overflow-hidden rounded-md border bg-transparent p-0 [&::-moz-color-swatch]:border-none [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-none"
                />
                <Input
                  value={accent}
                  onChange={(e) => setAccent(e.target.value)}
                  disabled={!isOwner}
                  className="w-32"
                />
              </Row>
            </Stack>
            {isOwner ? (
              <div>
                <Button onClick={save} disabled={pending}>
                  {pending ? "Saving…" : "Save changes"}
                </Button>
              </div>
            ) : (
              <Text variant="muted">Only owners can edit organisation settings.</Text>
            )}
          </Stack>
        </CardContent>
      </Card>

      <StripeConnectCard orgId={currentOrg._id} isOwner={isOwner} />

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
              <LeaveOrganisationDialog
                orgId={currentOrg._id}
                orgName={currentOrg.name}
                onLeft={() => navigate({ to: "/dashboard" })}
              >
                <Button variant="outline">Leave organisation</Button>
              </LeaveOrganisationDialog>
            </div>
          </Stack>
        </CardContent>
      </Card>

      {isOwner ? (
        <Card className="border-destructive/40">
          <CardHeader>
            <CardTitle className="text-destructive">Danger zone</CardTitle>
          </CardHeader>
          <CardContent>
            <DeleteOrganisationDialog
              orgId={currentOrg._id}
              onDeleted={() => navigate({ to: "/dashboard" })}
            >
              <Button variant="destructive">Delete organisation</Button>
            </DeleteOrganisationDialog>
          </CardContent>
        </Card>
      ) : null}
    </Stack>
  );
}
