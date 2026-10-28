import type { ComponentType, ReactNode } from "react";
import { useFormContext } from "@/components/forms/form-context";
import { SubmitButton } from "@/components/forms/form-fields";
import { UnsavedChangesGuard } from "@/components/forms/unsaved-changes-guard";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";

type OrgSettingsForm = {
  AppForm: ComponentType<{ children?: ReactNode }>;
  handleSubmit: () => Promise<void>;
  reset: () => void;
};

function OrgSettingsUnsavedGuard() {
  const form = useFormContext();

  return (
    <form.Subscribe selector={(state) => !state.isDefaultValue}>
      {(hasChanges) => <UnsavedChangesGuard when={hasChanges} onDiscard={() => form.reset()} />}
    </form.Subscribe>
  );
}

/**
 * One card of the organisation settings page: its own form, Save button and
 * unsaved-changes guard, so saving a card never carries another card's edits.
 */
export function OrgSettingsFormCard({
  title,
  description,
  form,
  isAdmin,
  submitLabel,
  requireNonEmpty,
  children,
}: {
  title: string;
  description?: ReactNode;
  form: OrgSettingsForm;
  isAdmin: boolean;
  submitLabel: string;
  requireNonEmpty: string[];
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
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
            <Stack gap={4}>{children}</Stack>
          </CardContent>
          <CardFooter>
            {isAdmin ? (
              <SubmitButton pendingLabel="Saving…" requireDirty requireNonEmpty={requireNonEmpty}>
                {submitLabel}
              </SubmitButton>
            ) : (
              <Text variant="muted">Only admins can edit organisation settings.</Text>
            )}
          </CardFooter>
          {isAdmin ? <OrgSettingsUnsavedGuard /> : null}
        </form.AppForm>
      </form>
    </Card>
  );
}
