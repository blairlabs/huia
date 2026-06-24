import { useState } from "react";
import { createFileRoute, notFound, useNavigate } from "@tanstack/react-router";
import { useQuery, useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { CenteredMessage, Muted, PageTitle, Stack } from "@/components/primitives";
import { Brand } from "@/components/brand";

export const Route = createFileRoute("/$org/$event/register")({
  component: Register,
});

type AnswerValue = string | boolean | null;

function Register() {
  const { org, event } = Route.useParams();
  const data = useQuery(api.events.getPublic, {
    orgSlug: org,
    eventSlug: event,
  });
  const register = useMutation(api.registrations.register);
  const navigate = useNavigate();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({});
  const [pending, setPending] = useState(false);

  const isLoading = data === undefined;
  const isNotFound = data === null;

  if (isLoading) return <CenteredMessage className="min-h-svh">Loading…</CenteredMessage>;
  if (isNotFound) return notFound();
  if (!data.event.registrationOpen)
    return <CenteredMessage className="min-h-svh">Registration isn't available.</CenteredMessage>;

  const fields = data.fields;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    try {
      const { accessToken } = await register({
        orgSlug: org,
        eventSlug: event,
        attendeeName: name,
        attendeeEmail: email,
        answers,
      });
      toast.success("You're registered!");
      await navigate({ to: "/t/$token", params: { token: accessToken } });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Registration failed");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mx-auto max-w-xl px-6 py-10">
      <Brand to="/home" className="mb-8" />
      <Stack gap={6}>
        <Stack gap={1}>
          <PageTitle>Register for {data.event.name}</PageTitle>
          <Muted>Free registration · a ticket will be emailed to you.</Muted>
        </Stack>

        <Card>
          <CardContent className="py-6">
            <form onSubmit={submit}>
              <Stack gap={4}>
                <Stack gap={2}>
                  <Label htmlFor="name">Full name</Label>
                  <Input
                    id="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </Stack>
                <Stack gap={2}>
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </Stack>

                {fields.map((field) => {
                  const id = `field-${field._id}`;
                  const set = (value: AnswerValue) =>
                    setAnswers((a) => ({ ...a, [field._id]: value }));
                  return (
                    <Stack key={field._id} gap={2}>
                      <Label htmlFor={id}>
                        {field.label}
                        {field.required ? " *" : ""}
                      </Label>
                      {field.type === "text" ? (
                        <Input
                          id={id}
                          required={field.required}
                          onChange={(e) => set(e.target.value)}
                        />
                      ) : field.type === "textarea" ? (
                        <Textarea
                          id={id}
                          required={field.required}
                          onChange={(e) => set(e.target.value)}
                        />
                      ) : field.type === "select" ? (
                        <NativeSelect
                          id={id}
                          required={field.required}
                          defaultValue=""
                          onChange={(e) => set(e.target.value)}
                        >
                          <NativeSelectOption value="" disabled>
                            Select…
                          </NativeSelectOption>
                          {(field.options ?? []).map((opt) => (
                            <NativeSelectOption key={opt} value={opt}>
                              {opt}
                            </NativeSelectOption>
                          ))}
                        </NativeSelect>
                      ) : (
                        <div className="flex items-center gap-2">
                          <Checkbox id={id} onCheckedChange={(c) => set(c)} />
                          <Label htmlFor={id} className="font-normal">
                            Yes
                          </Label>
                        </div>
                      )}
                    </Stack>
                  );
                })}

                <Button type="submit" disabled={pending}>
                  {pending ? "Registering…" : "Complete registration"}
                </Button>
              </Stack>
            </form>
          </CardContent>
        </Card>
      </Stack>
    </div>
  );
}
