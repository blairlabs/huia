import { useForm } from "@tanstack/react-form";
import { useNavigate } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { z } from "zod";
import { TextFormField } from "@/components/forms/tanstack-fields";
import { Stack } from "@/components/primitives";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";

const createOrgSchema = z.object({
  name: z.string().trim().min(1, "Organisation name is required"),
});

export function NewOrganisationForm() {
  const create = useMutation(api.organizations.create);
  const navigate = useNavigate();

  const form = useForm({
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
        <form.Field name="name">
          {(field) => (
            <TextFormField
              field={field}
              label="Organisation name"
              placeholder="UN Youth New Zealand"
              autoFocus
            />
          )}
        </form.Field>
        <form.Subscribe
          selector={(state) => ({
            canSubmit: state.canSubmit,
            isSubmitting: state.isSubmitting,
            name: state.values.name,
          })}
        >
          {({ canSubmit, isSubmitting, name }) => (
            <Button type="submit" disabled={isSubmitting || !canSubmit || !name.trim()}>
              {isSubmitting ? "Creating…" : "Create organisation"}
            </Button>
          )}
        </form.Subscribe>
      </Stack>
    </form>
  );
}
