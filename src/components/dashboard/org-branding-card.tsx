import { useEffect, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { useOrg } from "@/lib/use-org";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { LogoUpload } from "@/components/dashboard/logo-upload";
import { toastError } from "@/lib/toast";

type Org = NonNullable<ReturnType<typeof useOrg>["org"]>;

export function OrgBrandingCard({ org, isOwner }: { org: Org; isOwner: boolean }) {
  const update = useMutation(api.organizations.updateBranding);
  const [name, setName] = useState(org.name);
  const [accent, setAccent] = useState(org.accentColor ?? "#18181b");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    setName(org.name);
    setAccent(org.accentColor ?? "#18181b");
  }, [org]);

  async function save() {
    setPending(true);
    try {
      await update({ orgId: org._id, name: name.trim(), accentColor: accent });
      toast.success("Settings saved");
    } catch (err) {
      toastError(err, "Could not save organisation settings");
    } finally {
      setPending(false);
    }
  }

  return (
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
            orgId={org._id}
            currentLogoUrl={org.logoUrl}
            orgName={org.name}
            orgSeed={org._id}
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
  );
}
