import { useMutation } from "convex/react";
import { toast } from "sonner";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import type { useOrg } from "@/lib/use-org";
import { useAppForm } from "@/components/forms/form";
import { resetIfUnedited, useSyncedForm } from "@/hooks/use-synced-form";
import { OrgSettingsFormCard } from "@/components/dashboard/org-settings-form-card";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { RichTextEditor } from "@/components/rich-text-editor";
import { richTextFieldSchema } from "@/lib/rich-text-content";
import { richTextToPlainText } from "@/convex/lib/richTextPlainText";
import { toastError } from "@/lib/toast";

type Org = NonNullable<ReturnType<typeof useOrg>["org"]>;

const PUBLIC_DESCRIPTION_MAX_CHARS = 500;

const detailsSchema = z.object({
  name: z.string().trim().min(1, "Organisation name is required"),
  publicDescription: richTextFieldSchema.superRefine((value, ctx) => {
    if (richTextToPlainText(value).length > PUBLIC_DESCRIPTION_MAX_CHARS) {
      ctx.addIssue({
        code: "custom",
        message: `Keep the public description under ${PUBLIC_DESCRIPTION_MAX_CHARS} characters`,
      });
    }
  }),
});

function detailsDraft(org: Org): z.input<typeof detailsSchema> {
  return { name: org.name, publicDescription: org.publicDescription };
}

export function OrgDetailsCard({ org, isAdmin }: { org: Org; isAdmin: boolean }) {
  const update = useMutation(api.organizations.updateBranding);

  const form = useAppForm({
    defaultValues: detailsDraft(org),
    validators: { onSubmit: detailsSchema },
    onSubmit: async ({ value }) => {
      try {
        const parsed = detailsSchema.parse(value);
        await update({ name: parsed.name, publicDescription: parsed.publicDescription });
        // Clear the dirty state so normalised server values sync back in.
        resetIfUnedited(form, value, parsed);
        toast.success("Organisation saved");
      } catch (err) {
        toastError(err, "Could not save the organisation");
      }
    },
  });

  useSyncedForm(
    form,
    `${org.name}::${JSON.stringify(org.publicDescription ?? null)}`,
    org._id,
    () => detailsDraft(org),
  );

  return (
    <OrgSettingsFormCard
      title="Organisation"
      form={form}
      isAdmin={isAdmin}
      submitLabel="Save changes"
      requireNonEmpty={["name"]}
    >
      <form.AppField name="name">
        {(field) => <field.TextField id="org-name" label="Organisation name" disabled={!isAdmin} />}
      </form.AppField>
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
    </OrgSettingsFormCard>
  );
}
