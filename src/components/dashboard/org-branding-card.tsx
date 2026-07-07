import { useMutation } from "convex/react";
import type { FunctionArgs } from "convex/server";
import { toast } from "sonner";
import type { JSONContent } from "@tiptap/react";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import type { useOrg } from "@/lib/use-org";
import { useAppForm } from "@/components/forms/form";
import { UnsavedChangesGuard } from "@/components/forms/unsaved-changes-guard";
import { resetIfUnedited, useSyncedForm } from "@/hooks/use-synced-form";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { LogoUpload } from "@/components/dashboard/logo-upload";
import { RichTextEditor } from "@/components/rich-text-editor";
import { richTextToPlainText } from "@/lib/rich-text-content";
import { AccentPreview } from "@/components/dashboard/accent-preview";
import { toastError } from "@/lib/toast";

type Org = NonNullable<ReturnType<typeof useOrg>["org"]>;
type UpdateBrandingArgs = FunctionArgs<typeof api.organizations.updateBranding>;

const PUBLIC_DESCRIPTION_MAX_CHARS = 500;

const brandingSchema = z.object({
  name: z.string().trim().min(1, "Organisation name is required"),
  accent: z.string().trim().min(1, "Accent colour is required"),
  publicDescription: z.custom<JSONContent | undefined>().superRefine((value, ctx) => {
    if (richTextToPlainText(value).length > PUBLIC_DESCRIPTION_MAX_CHARS) {
      ctx.addIssue({
        code: "custom",
        message: `Keep the public description under ${PUBLIC_DESCRIPTION_MAX_CHARS} characters`,
      });
    }
  }),
});

function brandingDraft(org: Org) {
  return {
    name: org.name,
    accent: org.accentColor ?? "#18181b",
    publicDescription: org.publicDescription as JSONContent | undefined,
  };
}

export function OrgBrandingCard({ org, isOwner }: { org: Org; isOwner: boolean }) {
  const update = useMutation(api.organizations.updateBranding);

  async function save(value: ReturnType<typeof brandingDraft>) {
    const parsed = brandingSchema.parse(value);
    await update({
      orgId: org._id,
      name: parsed.name,
      accentColor: parsed.accent,
      publicDescription: parsed.publicDescription as UpdateBrandingArgs["publicDescription"],
    });
    return parsed;
  }

  const form = useAppForm({
    defaultValues: brandingDraft(org),
    validators: { onSubmit: brandingSchema },
    onSubmit: async ({ value }) => {
      try {
        const saved = await save(value);
        // Clear the dirty state so normalised server values sync back in.
        resetIfUnedited(form, value, saved);
        toast.success("Settings saved");
      } catch (err) {
        toastError(err, "Could not save organisation settings");
      }
    },
  });

  useSyncedForm(
    form,
    `${org.name}::${org.accentColor ?? ""}::${JSON.stringify(org.publicDescription ?? null)}`,
    org._id,
    () => brandingDraft(org),
  );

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
                kind="icon"
                orgId={org._id}
                currentUrl={org.iconUrl}
                orgName={org.name}
                orgSeed={org._id}
                disabled={!isOwner}
              />
              <LogoUpload
                kind="logo"
                orgId={org._id}
                currentUrl={org.logoUrl}
                orgName={org.name}
                orgSeed={org._id}
                disabled={!isOwner}
              />
              <Stack gap={3}>
                <form.AppField name="accent">
                  {(field) => (
                    <field.ColorPickerField
                      id="accent"
                      label="Accent colour"
                      disabled={!isOwner}
                      fallbackColor="#18181b"
                      swatchAriaLabel="Accent colour"
                      hexAriaLabel="Accent colour hex code"
                    />
                  )}
                </form.AppField>
                <form.Subscribe selector={(state) => state.values.accent}>
                  {(accent) => <AccentPreview accent={accent} />}
                </form.Subscribe>
              </Stack>
              <form.AppField name="publicDescription">
                {(field) => (
                  <Stack gap={2}>
                    <Text className="font-medium text-foreground">Public description</Text>
                    <RichTextEditor
                      value={field.state.value}
                      onChange={field.handleChange}
                      disabled={!isOwner}
                    />
                    <Text variant="muted">Shown on your public organisation page.</Text>
                  </Stack>
                )}
              </form.AppField>
            </Stack>
          </CardContent>
          <CardFooter>
            {isOwner ? (
              <form.SubmitButton
                pendingLabel="Saving…"
                requireDirty
                requireNonEmpty={["name", "accent"]}
              >
                Save changes
              </form.SubmitButton>
            ) : (
              <Text variant="muted">Only owners can edit organisation settings.</Text>
            )}
          </CardFooter>
          {isOwner ? (
            <form.Subscribe selector={(state) => !state.isDefaultValue}>
              {(hasChanges) => (
                <UnsavedChangesGuard when={hasChanges} onDiscard={() => form.reset()} />
              )}
            </form.Subscribe>
          ) : null}
        </form.AppForm>
      </form>
    </Card>
  );
}
