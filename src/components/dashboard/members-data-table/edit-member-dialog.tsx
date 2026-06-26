import { useState, type FormEvent } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Stack } from "@/components/layout";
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
  const [pending, setPending] = useState(false);
  const [role, setRole] = useState<"owner" | "member">(member.role);

  function reset() {
    setRole(member.role);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    try {
      await changeRole({ membershipId: member._id, role });
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update role");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (next) reset();
      }}
    >
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Edit member role</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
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
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
