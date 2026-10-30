import { useMutation } from "convex/react";
import { toast } from "sonner";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import type { useOrg } from "@/lib/use-org";
import { useAppForm } from "@/components/forms/form";
import { resetIfUnedited, useSyncedForm } from "@/hooks/use-synced-form";
import { OrgSettingsFormCard } from "@/features/organisation/org-settings-form-card";
import { toastError } from "@/lib/toast";
import { POLICY_URL_MAX_CHARS } from "@/shared/limits";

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
  .max(POLICY_URL_MAX_CHARS, `Shorten the link to ${POLICY_URL_MAX_CHARS} characters or fewer`)
  .refine((value) => value === "" || isHttpsUrl(value), "Enter an https:// link");

const legalSchema = z.object({
  termsUrl: policyUrlSchema,
  privacyUrl: policyUrlSchema,
  refundPolicyUrl: policyUrlSchema,
});

function legalDraft(org: Org): z.input<typeof legalSchema> {
  return {
    termsUrl: org.termsUrl ?? "",
    privacyUrl: org.privacyUrl ?? "",
    refundPolicyUrl: org.refundPolicyUrl ?? "",
  };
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
          termsUrl: parsed.termsUrl || null,
          privacyUrl: parsed.privacyUrl || null,
          refundPolicyUrl: parsed.refundPolicyUrl || null,
        });
        resetIfUnedited(form, value, parsed);
        toast.success("Legal links saved");
      } catch (err) {
        toastError(err, "Could not save the legal links");
      }
    },
  });

  useSyncedForm(
    form,
    `${org.termsUrl ?? ""}::${org.privacyUrl ?? ""}::${org.refundPolicyUrl ?? ""}`,
    org._id,
    () => legalDraft(org),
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
      <form.AppField name="refundPolicyUrl">
        {(field) => (
          <field.TextField
            id="refund-policy-url"
            label="Refund policy link"
            description="Opens in a new tab on public pages and beside the price at checkout. Leave blank to hide it."
            type="url"
            placeholder="https://docs.example.com/refunds"
            disabled={!isAdmin}
          />
        )}
      </form.AppField>
    </OrgSettingsFormCard>
  );
}
