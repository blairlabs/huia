import { useNavigate } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { z } from "zod";
import { useAppForm } from "@/components/forms/form";
import { Stack } from "@/components/primitives";
import { api } from "@/convex/_generated/api";

const createOrgSchema = z.object({
  name: z.string().trim().min(1, "Organisation name is required"),
});

export function NewOrganisationForm() {
  const create = useMutation(api.organizations.create);
  const navigate = useNavigate();

  const form = useAppForm({
    defaultValues: { name: "" },
    validators: { onSubmit: createOrgSchema },
    onSubmit: async ({ value }) => {
      const parsed = createOrgSchema.parse(value);
      try {
        const org = await create({ name: parsed.name });
        if (org) await navigate({ to: "/dashboard/$org", params: { org: org.slug } });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not create org");
      }
    },
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void form.handleSubmit();
      }}
    >
      <Stack gap={4}>
        <form.AppField name="name">
          {(field) => (
            <field.TextField
              label="Organisation name"
              placeholder="UN Youth New Zealand"
              autoFocus
            />
          )}
        </form.AppField>
        <form.AppForm>
          <form.SubmitButton pendingLabel="Creating…" requireNonEmpty={["name"]}>
            Create organisation
          </form.SubmitButton>
        </form.AppForm>
      </Stack>
    </form>
  );
}
