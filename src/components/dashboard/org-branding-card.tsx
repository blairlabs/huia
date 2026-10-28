import { useMutation } from "convex/react";
import { toast } from "sonner";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import type { useOrg } from "@/lib/use-org";
import { useAppForm } from "@/components/forms/form";
import { resetIfUnedited, useSyncedForm } from "@/hooks/use-synced-form";
import { OrgSettingsFormCard } from "@/components/dashboard/org-settings-form-card";
import { Stack } from "@/components/layout";
import { LogoUpload } from "@/components/dashboard/logo-upload";
import { AccentPreview } from "@/components/dashboard/accent-preview";
import { toastError } from "@/lib/toast";

type Org = NonNullable<ReturnType<typeof useOrg>["org"]>;

const brandingSchema = z.object({
  accent: z.string().trim().min(1, "Accent colour is required"),
});

function brandingDraft(org: Org): z.input<typeof brandingSchema> {
  return { accent: org.accentColor ?? "#18181b" };
}

export function OrgBrandingCard({ org, isAdmin }: { org: Org; isAdmin: boolean }) {
  const update = useMutation(api.organizations.updateBranding);

  const form = useAppForm({
    defaultValues: brandingDraft(org),
    validators: { onSubmit: brandingSchema },
    onSubmit: async ({ value }) => {
      try {
        const parsed = brandingSchema.parse(value);
        await update({ accentColor: parsed.accent });
        // Clear the dirty state so normalised server values sync back in.
        resetIfUnedited(form, value, parsed);
        toast.success("Branding saved");
      } catch (err) {
        toastError(err, "Could not save branding");
      }
    },
  });

  useSyncedForm(form, org.accentColor ?? "", org._id, () => brandingDraft(org));

  return (
    <OrgSettingsFormCard
      title="Branding"
      form={form}
      isAdmin={isAdmin}
      submitLabel="Save changes"
      requireNonEmpty={["accent"]}
    >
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
    </OrgSettingsFormCard>
  );
}
