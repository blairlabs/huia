import { ORGANIZATION_LINK_LIMIT } from "@/shared/limits";
import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Row } from "@/components/layout";
import { Text } from "@/components/text";
import { Button } from "@/components/ui/button";
import { Field, FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAutoSave } from "@/components/settings/auto-save-state";
import {
  ORGANIZATION_LINK_PLATFORMS,
  ORGANIZATION_LINK_LABELS,
  organizationLinkPlatformSchema,
  organizationLinkSchema,
  type OrganizationLink,
} from "@/shared/organisations";

const platformOptions = ORGANIZATION_LINK_PLATFORMS.map((value) => ({
  value,
  label: ORGANIZATION_LINK_LABELS[value],
}));

function LinkForm({ link, onDone }: { link: OrganizationLink; onDone: () => void }) {
  const [draft, setDraft] = useState(link);
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const saveOrganizationLink = useMutation(api.organizations.saveOrganizationLink);
  const save = useAutoSave();

  return (
    <form
      className="flex flex-col gap-3 rounded-lg border p-4"
      onSubmit={async (event) => {
        event.preventDefault();
        const parsed = organizationLinkSchema.safeParse(draft);

        if (!parsed.success) {
          setError(parsed.error.issues[0]?.message);

          return;
        }

        setPending(true);

        const result = await save(() => saveOrganizationLink({ link: parsed.data }), {
          errorLabel: "Could not save the organisation link",
          inlineError: true,
        });

        setPending(false);

        if (result.ok) onDone();
        else setError(result.message);
      }}
    >
      <Select
        items={platformOptions}
        value={draft.platform}
        disabled={pending}
        onValueChange={(value) => {
          const parsed = organizationLinkPlatformSchema.safeParse(value);

          if (parsed.success) setDraft({ ...draft, platform: parsed.data });
        }}
      >
        <SelectTrigger aria-label="Platform">
          <SelectValue />
        </SelectTrigger>
        <SelectPopup>
          {platformOptions.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
      <Field className="items-stretch">
        <Input
          aria-label="Organisation link URL"
          type="url"
          required
          placeholder="https://example.com"
          value={draft.url}
          disabled={pending}
          aria-invalid={Boolean(error)}
          onChange={(event) => setDraft({ ...draft, url: event.target.value })}
        />
        {error ? (
          <FieldError match role="alert">
            {error}
          </FieldError>
        ) : null}
      </Field>
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          Save link
        </Button>
        <Button type="button" variant="outline" disabled={pending} onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function OrganizationLinkEditor({
  links,
  disabled,
}: {
  links: OrganizationLink[];
  disabled: boolean;
}) {
  const [editing, setEditing] = useState<OrganizationLink | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const removeOrganizationLink = useMutation(api.organizations.removeOrganizationLink);
  const save = useAutoSave();

  return (
    <div className="flex flex-col gap-3">
      {links.length === 0 && <Text variant="muted">No organisation links yet.</Text>}
      {links.map((link) => (
        <Row
          key={link.id}
          gap={3}
          className="flex-col items-stretch rounded-lg border p-4 sm:flex-row sm:items-center"
        >
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{ORGANIZATION_LINK_LABELS[link.platform]}</p>
            <Text variant="muted" className="truncate" title={link.url}>
              {link.url}
            </Text>
          </div>
          <Row className="shrink-0">
            <Button
              variant="outline"
              disabled={disabled || editing !== null || removing !== null}
              onClick={() => setEditing(link)}
              aria-label={`Edit ${ORGANIZATION_LINK_LABELS[link.platform]} link ${link.url}`}
            >
              Edit
            </Button>
            <Button
              variant="outline"
              disabled={disabled || editing !== null || removing !== null}
              onClick={async () => {
                setRemoving(link.id);
                await save(() => removeOrganizationLink({ id: link.id }), {
                  errorLabel: "Could not delete the organisation link",
                });
                setRemoving(null);
              }}
              aria-label={`Delete ${ORGANIZATION_LINK_LABELS[link.platform]} link ${link.url}`}
            >
              Delete
            </Button>
          </Row>
        </Row>
      ))}
      {editing && !disabled && (
        <LinkForm key={editing.id} link={editing} onDone={() => setEditing(null)} />
      )}
      <Button
        variant="outline"
        className="self-start"
        disabled={
          disabled ||
          editing !== null ||
          removing !== null ||
          links.length >= ORGANIZATION_LINK_LIMIT
        }
        onClick={() => setEditing({ id: crypto.randomUUID(), platform: "website", url: "" })}
      >
        Add link
      </Button>
    </div>
  );
}
