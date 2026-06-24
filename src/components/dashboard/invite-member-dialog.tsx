import { useState } from "react";
import { useQuery } from "convex/react";
import { toast } from "sonner";
import { HugeiconsIcon } from "@hugeicons/react";
import { Add01Icon } from "@hugeicons/core-free-icons";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Stack } from "@/components/primitives";
import { inviteMember } from "@/server/invitations";

export function InviteMemberDialog({ orgId }: { orgId: Id<"organizations"> }) {
  const org = useQuery(api.organizations.getById, { orgId });
  const [email, setEmail] = useState("");
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);

  async function submit() {
    const workosOrgId = org?.workosOrgId;
    if (!email.trim() || !workosOrgId) return;
    setPending(true);
    try {
      await inviteMember({ data: { email: email.trim(), workosOrgId } });
      toast.success(`Invitation sent to ${email.trim()}`);
      setOpen(false);
      setEmail("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not invite");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button>
            <HugeiconsIcon icon={Add01Icon} size={16} />
            Invite member
          </Button>
        }
      />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Invite a member</DialogTitle>
          <DialogDescription>They'll receive an email to join this organisation.</DialogDescription>
        </DialogHeader>
        <Stack gap={2}>
          <Label htmlFor="invite-email">Email address</Label>
          <Input
            id="invite-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="teammate@example.com"
            autoFocus
          />
        </Stack>
        <DialogFooter>
          <Button onClick={submit} disabled={pending || !email.trim()}>
            {pending ? "Sending…" : "Send invitation"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
