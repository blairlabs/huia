import { useEffect, useRef } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import type { useOrg } from "@/lib/use-org";
import { useAppForm } from "@/components/forms/form";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { LogoUpload } from "@/components/dashboard/logo-upload";
import { toastError } from "@/lib/toast";

type Org = NonNullable<ReturnType<typeof useOrg>["org"]>;

const brandingSchema = z.object({
  name: z.string().trim().min(1, "Organisation name is required"),
  accent: z.string().trim().min(1, "Accent colour is required"),
});

export function OrgBrandingCard({ org, isOwner }: { org: Org; isOwner: boolean }) {
  const update = useMutation(api.organizations.updateBranding);
  const initializedOrgIdRef = useRef<string | null>(null);

  const form = useAppForm({
    defaultValues: {
      name: org.name,
      accent: org.accentColor ?? "#18181b",
    },
    validators: { onSubmit: brandingSchema },
    onSubmit: async ({ value }) => {
      const parsed = brandingSchema.parse(value);
      try {
        await update({ orgId: org._id, name: parsed.name, accentColor: parsed.accent });
        form.reset({ name: parsed.name, accent: parsed.accent });
        toast.success("Settings saved");
      } catch (err) {
        toastError(err, "Could not save organisation settings");
      }
    },
  });

  useEffect(() => {
    if (initializedOrgIdRef.current === org._id) return;
    initializedOrgIdRef.current = org._id;
    form.reset({
      name: org.name,
      accent: org.accentColor ?? "#18181b",
    });
  }, [org._id, org.name, org.accentColor, form]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Branding</CardTitle>
      </CardHeader>
      <form
        className="contents"
        onSubmit={(e) => {
          e.preventDefault();
          void form.handleSubmit();
        }}
      >
        <form.AppForm>
          <CardContent>
            <Stack gap={4}>
              <form.AppField name="name">
                {(field) => (
                  <field.TextField id="org-name" label="Organisation name" disabled={!isOwner} />
                )}
              </form.AppField>
              <LogoUpload
                orgId={org._id}
                currentLogoUrl={org.logoUrl}
                orgName={org.name}
                orgSeed={org._id}
                disabled={!isOwner}
              />
              <form.AppField name="accent">
                {(field) => (
                  <Stack gap={2}>
                    <Label htmlFor="accent">Accent colour</Label>
                    <Row gap={2}>
                      <input
                        id="accent"
                        type="color"
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value)}
                        disabled={!isOwner}
                        className="size-8 cursor-pointer overflow-hidden rounded-md border bg-transparent p-0 [&::-moz-color-swatch]:border-none [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-none"
                      />
                      <Input
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value)}
                        disabled={!isOwner}
                        className="w-32"
                        aria-label="Accent colour hex code"
                      />
                    </Row>
                  </Stack>
                )}
              </form.AppField>
            </Stack>
          </CardContent>
          <CardFooter>
            {isOwner ? (
              <form.SubmitButton pendingLabel="Saving…" requireNonEmpty={["name", "accent"]}>
                Save changes
              </form.SubmitButton>
            ) : (
              <Text variant="muted">Only owners can edit organisation settings.</Text>
            )}
          </CardFooter>
        </form.AppForm>
      </form>
    </Card>
  );
}
