import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Stack } from "@/components/layout";
import { FormDialog } from "@/components/dashboard/form-dialog";
import type { Member } from "./types";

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
  const [role, setRole] = useState<"owner" | "member">(member.role);

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Edit member role"
      contentClassName="sm:max-w-sm"
      submitLabel="Save changes"
      errorLabel="Failed to update role"
      onReset={() => setRole(member.role)}
      onSubmit={async () => {
        await changeRole({ membershipId: member._id, role });
      }}
    >
      <Stack gap={2}>
        <Label htmlFor={`member-${member._id}-role`}>Role</Label>
        <NativeSelect
          id={`member-${member._id}-role`}
          value={role}
          onChange={(e) => setRole(e.target.value as "owner" | "member")}
          autoFocus
        >
          <NativeSelectOption value="owner">Owner</NativeSelectOption>
          <NativeSelectOption value="member">Member</NativeSelectOption>
        </NativeSelect>
      </Stack>
    </FormDialog>
  );
}
