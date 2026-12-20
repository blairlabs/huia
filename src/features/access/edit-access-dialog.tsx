import { useMutation } from "convex/react";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { toast } from "@/lib/toast";
import { EntityAvatar } from "@/components/entity-avatar";
import { personAvatarSeed } from "@/lib/avatar-fallback";
import { FormDialog } from "@/components/form-dialog";
import { useAppFormContext } from "@/components/forms/form";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { membershipRoleLabel } from "@/shared/permissions";
import { activeRole, personName } from "@/features/access/access-types";
import type { AccessRoleChoice, Person } from "@/features/access/access-types";
import { parseValidated } from "@/lib/schema-validator";

const editAccessSchema = z.object({
  role: z.enum(["admin", "helper", "none"]),
});

type EditAccessFormValues = z.input<typeof editAccessSchema>;

const ROLE_OPTIONS = [
  { label: "Admin", value: "admin" },
  { label: "Helper", value: "helper" },
  { label: "No access", value: "none" },
];

const ROLE_DESCRIPTIONS: Record<AccessRoleChoice, string> = {
  admin: "Manages events, settings, and access.",
  helper: "Checks participants in and reprints badges at the door.",
  none: "Cannot open the dashboard.",
};

function defaultValues(person: Person): EditAccessFormValues {
  return { role: activeRole(person) ?? "none" };
}

function EditAccessFields({ person, isCurrentUser }: { person: Person; isCurrentUser: boolean }) {
  const form = useAppFormContext({
    defaultValues: { role: "none" } satisfies EditAccessFormValues,
  });

  const name = personName(person);

  return (
    <>
      <Row gap={2}>
        <EntityAvatar
          size={32}
          seed={personAvatarSeed(person.user)}
          name={name}
          src={person.user.profilePictureUrl}
        />
        <Stack gap={0}>
          <Row gap={2}>
            <span className="text-sm font-medium">{name}</span>
            {isCurrentUser ? (
              <Text variant="caption" as="span">
                You
              </Text>
            ) : null}
          </Row>
          <Text variant="caption" as="span">
            {person.user.email}
          </Text>
        </Stack>
      </Row>
      <form.Subscribe selector={(state) => state.values.role}>
        {(selectedRole) => (
          <form.AppField name="role">
            {(field) => (
              <field.SelectField
                id={`access-${person.user._id}-role`}
                label="Role"
                placeholder="Select role"
                description={ROLE_DESCRIPTIONS[selectedRole]}
                options={ROLE_OPTIONS}
              />
            )}
          </form.AppField>
        )}
      </form.Subscribe>
    </>
  );
}

/** Dialog for choosing a person's role, revoking access when set to `"none"` and granting otherwise. */
export function EditAccessDialog({
  person,
  isCurrentUser,
  open,
  onOpenChange,
}: {
  person: Person;
  isCurrentUser: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const grant = useMutation(api.memberships.grant);
  const revoke = useMutation(api.memberships.revoke);

  return (
    <FormDialog<EditAccessFormValues>
      open={open}
      onOpenChange={onOpenChange}
      title="Edit access"
      size="sm"
      submitLabel="Save changes"
      pendingLabel="Saving…"
      errorLabel="Could not update access. Try again."
      requireDirty
      defaultValues={defaultValues(person)}
      getDefaultValues={() => defaultValues(person)}
      validators={{ onSubmit: editAccessSchema }}
      onSubmit={async ({ value }) => {
        const parsed = parseValidated(editAccessSchema, value);
        const currentRole = activeRole(person);

        if (parsed.role === "none") {
          if (person.membership?.status === "active") {
            await revoke({ membershipId: person.membership._id });
            toast.success("Access revoked");
          }

          return;
        }

        await grant({ userId: person.user._id, role: parsed.role });

        if (currentRole) {
          toast.success(`Role updated to ${membershipRoleLabel(parsed.role).toLowerCase()}`);
        } else {
          toast.success(`${membershipRoleLabel(parsed.role)} access granted`);
        }
      }}
    >
      <EditAccessFields person={person} isCurrentUser={isCurrentUser} />
    </FormDialog>
  );
}
