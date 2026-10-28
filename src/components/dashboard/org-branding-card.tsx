import { useMutation } from "convex/react";
import { toast } from "sonner";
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
import { richTextFieldSchema } from "@/lib/rich-text-content";
import { richTextToPlainText } from "@/convex/lib/richTextPlainText";
import { AccentPreview } from "@/components/dashboard/accent-preview";
import { toastError } from "@/lib/toast";

type Org = NonNullable<ReturnType<typeof useOrg>["org"]>;

const PUBLIC_DESCRIPTION_MAX_CHARS = 500;

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

const policyUrlSchema = z
  .string()
  .trim()
  .refine((value) => value === "" || isHttpsUrl(value), "Enter an https:// link");

const brandingSchema = z.object({
  name: z.string().trim().min(1, "Organisation name is required"),
  accent: z.string().trim().min(1, "Accent colour is required"),
  publicDescription: richTextFieldSchema.superRefine((value, ctx) => {
    if (richTextToPlainText(value).length > PUBLIC_DESCRIPTION_MAX_CHARS) {
      ctx.addIssue({
        code: "custom",
        message: `Keep the public description under ${PUBLIC_DESCRIPTION_MAX_CHARS} characters`,
      });
    }
  }),
  termsUrl: policyUrlSchema,
  privacyUrl: policyUrlSchema,
});

function brandingDraft(org: Org): z.input<typeof brandingSchema> {
  return {
    name: org.name,
    accent: org.accentColor ?? "#18181b",
    publicDescription: org.publicDescription,
    termsUrl: org.termsUrl ?? "",
    privacyUrl: org.privacyUrl ?? "",
  };
}

export function OrgBrandingCard({ org, isAdmin }: { org: Org; isAdmin: boolean }) {
  const update = useMutation(api.organizations.updateBranding);

  async function save(value: ReturnType<typeof brandingDraft>) {
    const parsed = brandingSchema.parse(value);
    await update({
      name: parsed.name,
      accentColor: parsed.accent,
      publicDescription: parsed.publicDescription,
      // Empty hides the link.
      termsUrl: parsed.termsUrl || null,
      privacyUrl: parsed.privacyUrl || null,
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
    `${org.name}::${org.accentColor ?? ""}::${JSON.stringify(org.publicDescription ?? null)}::${org.termsUrl ?? ""}::${org.privacyUrl ?? ""}`,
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
                  <field.TextField id="org-name" label="Organisation name" disabled={!isAdmin} />
                )}
              </form.AppField>
              <LogoUpload kind="icon" currentPreview={org.iconPreview} disabled={!isAdmin} />
              <LogoUpload kind="logo" currentPreview={org.logoPreview} disabled={!isAdmin} />
              <Stack gap={3}>
                <form.AppField name="accent">
                  {(field) => (
                    <field.ColorPickerField
                      id="accent"
                      label="Accent colour"
                      disabled={!isAdmin}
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
                      disabled={!isAdmin}
                    />
                    <Text variant="muted">Shown on the organisation page.</Text>
                  </Stack>
                )}
              </form.AppField>
              <form.AppField name="termsUrl">
                {(field) => (
                  <field.TextField
                    id="terms-url"
                    label="Event terms link"
                    description="Opens in a new tab on public pages. Leave blank to hide it."
                    type="url"
                    placeholder="https://docs.example.com/terms"
                    disabled={!isAdmin}
                  />
                )}
              </form.AppField>
              <form.AppField name="privacyUrl">
                {(field) => (
                  <field.TextField
                    id="privacy-url"
                    label="Privacy policy link"
                    description="Opens in a new tab on public pages. Leave blank to hide it."
                    type="url"
                    placeholder="https://docs.example.com/privacy"
                    disabled={!isAdmin}
                  />
                )}
              </form.AppField>
            </Stack>
          </CardContent>
          <CardFooter>
            {isAdmin ? (
              <form.SubmitButton
                pendingLabel="Saving…"
                requireDirty
                requireNonEmpty={["name", "accent"]}
              >
                Save changes
              </form.SubmitButton>
            ) : (
              <Text variant="muted">Only admins can edit organisation settings.</Text>
            )}
          </CardFooter>
          {isAdmin ? (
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
