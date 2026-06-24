import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CenteredMessage, Muted, PageTitle, Row, Stack } from "@/components/primitives";
import { OrgSettingsSkeleton } from "@/components/dashboard/skeletons";
import { useOrg } from "@/lib/use-org";

export const Route = createFileRoute("/dashboard/$org/settings")({
  component: OrgSettings,
});

function OrgSettings() {
  const { org, isOwner } = useOrg();
  const update = useMutation(api.organizations.updateBranding);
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

  if (isLoading) return <OrgSettingsSkeleton />;
  if (isNotFound) return <CenteredMessage>Organisation not found.</CenteredMessage>;

  const currentOrg = org;

  async function save() {
    setPending(true);
    try {
      await update({ orgId: currentOrg._id, name: name.trim(), accentColor: accent });
      toast.success("Settings saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save");
    } finally {
      setPending(false);
    }
  }

  return (
    <Stack gap={6}>
      <PageTitle>Settings</PageTitle>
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
            <Stack gap={2}>
              <Label htmlFor="accent">Accent colour</Label>
              <Row gap={2}>
                <input
                  id="accent"
                  type="color"
                  value={accent}
                  onChange={(e) => setAccent(e.target.value)}
                  disabled={!isOwner}
                  className="size-9 cursor-pointer overflow-hidden rounded-md border bg-transparent p-0 [&::-moz-color-swatch]:border-none [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-none"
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
              <Muted>Only owners can edit organisation settings.</Muted>
            )}
          </Stack>
        </CardContent>
      </Card>
    </Stack>
  );
}
