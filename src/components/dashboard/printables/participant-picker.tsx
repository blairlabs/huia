import { useMemo, useState } from "react";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";

type Participant = {
  _id: Id<"registrations">;
  attendeeName: string;
  attendeeEmail: string;
};

export function ParticipantPicker({
  registrations,
  selected,
  onChange,
}: {
  registrations: Participant[];
  selected: Set<Id<"registrations">>;
  onChange: (next: Set<Id<"registrations">>) => void;
}) {
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return registrations;
    return registrations.filter(
      (r) => r.attendeeName.toLowerCase().includes(q) || r.attendeeEmail.toLowerCase().includes(q),
    );
  }, [registrations, search]);

  function toggle(id: Id<"registrations">, checked: boolean) {
    const next = new Set(selected);
    if (checked) next.add(id);
    else next.delete(id);
    onChange(next);
  }

  function selectAllFiltered() {
    const next = new Set(selected);
    for (const r of filtered) next.add(r._id);
    onChange(next);
  }

  function clearFiltered() {
    const next = new Set(selected);
    for (const r of filtered) next.delete(r._id);
    onChange(next);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Participants</CardTitle>
      </CardHeader>
      <CardContent>
        {registrations.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyTitle>No participants yet</EmptyTitle>
              <EmptyDescription>
                Once people register they&rsquo;ll appear here to print badges.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <Stack gap={3}>
            <Input
              placeholder="Search by name or email…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Row gap={2}>
              <Button variant="outline" size="sm" onClick={selectAllFiltered}>
                Select all
              </Button>
              <Button variant="ghost" size="sm" onClick={clearFiltered}>
                Clear
              </Button>
              <Text variant="muted" className="ml-auto tabular-nums">
                {selected.size} selected
              </Text>
            </Row>
            {filtered.length === 0 ? (
              <Empty className="border">
                <EmptyHeader>
                  <EmptyTitle>No matches</EmptyTitle>
                  <EmptyDescription>No participants match your search.</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <Stack gap={1} className="max-h-80 overflow-auto">
                {filtered.map((reg) => (
                  <Label
                    key={reg._id}
                    className="cursor-pointer rounded-md p-2 font-normal hover:bg-muted/50"
                  >
                    <Checkbox
                      checked={selected.has(reg._id)}
                      onCheckedChange={(checked) => toggle(reg._id, checked === true)}
                    />
                    <Stack gap={0}>
                      <span className="text-sm font-medium">{reg.attendeeName}</span>
                      <span className="text-xs text-muted-foreground">{reg.attendeeEmail}</span>
                    </Stack>
                  </Label>
                ))}
              </Stack>
            )}
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}
