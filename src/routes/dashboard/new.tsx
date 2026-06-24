import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Brand } from "@/components/brand";
import { Muted, PageTitle, Stack } from "@/components/primitives";

export const Route = createFileRoute("/dashboard/new")({ component: NewOrg });

function NewOrg() {
  const create = useMutation(api.organizations.create);
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setPending(true);
    try {
      const org = await create({ name: name.trim() });
      if (org) await navigate({ to: "/dashboard/$org", params: { org: org.slug } });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create org");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex min-h-svh items-center justify-center p-6">
      <Stack gap={6} className="w-full max-w-sm">
        <Brand to="/home" />
        <Stack gap={1}>
          <PageTitle>Create an organisation</PageTitle>
          <Muted>Your organisation is the home for your events and team.</Muted>
        </Stack>
        <form onSubmit={submit}>
          <Stack gap={4}>
            <Stack gap={2}>
              <Label htmlFor="name">Organisation name</Label>
              <Input
                id="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="UN Youth New Zealand"
                autoFocus
              />
            </Stack>
            <Button type="submit" disabled={pending || !name.trim()}>
              {pending ? "Creating…" : "Create organisation"}
            </Button>
          </Stack>
        </form>
      </Stack>
    </div>
  );
}
