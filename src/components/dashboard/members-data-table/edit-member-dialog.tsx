import { useMutation } from "convex/react";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { useAppFormContext } from "@/components/forms/form";
import { FormDialog } from "@/components/dashboard/form-dialog";
import type { Member } from "@/components/dashboard/members-data-table/types";

const editMemberSchema = z.object({
  role: z.enum(["owner", "member"]),
});

type EditMemberFormValues = z.infer<typeof editMemberSchema>;

function EditMemberRoleField({ memberId }: { memberId: Member["_id"] }) {
  const form = useAppFormContext({
    defaultValues: { role: "member" } satisfies EditMemberFormValues,
  });

  return (
    <form.AppField name="role">
      {(field) => (
        <field.NativeSelectField
          id={`member-${memberId}-role`}
          label="Role"
          options={[
            { label: "Owner", value: "owner" },
            { label: "Member", value: "member" },
          ]}
          autoFocus
        />
      )}
    </form.AppField>
  );
}

export function EditMemberDialog({
  member,
  open,
  onOpenChange,
}: {
  member: Member;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const changeRole = useMutation(api.memberships.changeRole);

  return (
    <FormDialog<EditMemberFormValues>
      open={open}
      onOpenChange={onOpenChange}
      title="Edit member role"
      contentClassName="sm:max-w-sm"
      submitLabel="Save changes"
      errorLabel="Failed to update role"
      requireDirty
      defaultValues={{ role: member.role }}
      getDefaultValues={() => ({ role: member.role })}
      validators={{ onSubmit: editMemberSchema }}
      onSubmit={async ({ value }) => {
        await changeRole({ membershipId: member._id, role: value.role });
      }}
    >
      <EditMemberRoleField memberId={member._id} />
    </FormDialog>
  );
}
