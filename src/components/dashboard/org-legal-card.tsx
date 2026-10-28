import { useMutation } from "convex/react";
import { toast } from "sonner";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import type { useOrg } from "@/lib/use-org";
import { useAppForm } from "@/components/forms/form";
import { resetIfUnedited, useSyncedForm } from "@/hooks/use-synced-form";
import { OrgSettingsFormCard } from "@/components/dashboard/org-settings-form-card";
import { toastError } from "@/lib/toast";

type Org = NonNullable<ReturnType<typeof useOrg>["org"]>;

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

const legalSchema = z.object({
  termsUrl: policyUrlSchema,
  privacyUrl: policyUrlSchema,
});

function legalDraft(org: Org): z.input<typeof legalSchema> {
  return { termsUrl: org.termsUrl ?? "", privacyUrl: org.privacyUrl ?? "" };
}

export function OrgLegalCard({ org, isAdmin }: { org: Org; isAdmin: boolean }) {
  const update = useMutation(api.organizations.updateBranding);

  const form = useAppForm({
    defaultValues: legalDraft(org),
    validators: { onSubmit: legalSchema },
    onSubmit: async ({ value }) => {
      try {
        const parsed = legalSchema.parse(value);
        await update({
          // Empty hides the link.
          termsUrl: parsed.termsUrl || null,
          privacyUrl: parsed.privacyUrl || null,
        });
        // Clear the dirty state so normalised server values sync back in.
        resetIfUnedited(form, value, parsed);
        toast.success("Legal links saved");
      } catch (err) {
        toastError(err, "Could not save the legal links");
      }
    },
  });

  useSyncedForm(form, `${org.termsUrl ?? ""}::${org.privacyUrl ?? ""}`, org._id, () =>
    legalDraft(org),
  );

  return (
    <OrgSettingsFormCard
      title="Legal"
      form={form}
      isAdmin={isAdmin}
      submitLabel="Save links"
      requireNonEmpty={[]}
    >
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
    </OrgSettingsFormCard>
  );
}
