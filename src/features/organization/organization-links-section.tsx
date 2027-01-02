import { useState } from "react";
import type { ReactNode } from "react";
import { useMutation } from "convex/react";
import { LinkIcon, PlusIcon } from "lucide-react";
import type { z } from "zod";
import { api } from "@/convex/_generated/api";
import { ActionConfirmationDialog } from "@/components/action-confirmation-dialog";
import { EmptyState } from "@/components/empty-state";
import { FormDialog } from "@/components/form-dialog";
import { useAppFormContext } from "@/components/forms/form";
import { SettingsSection } from "@/components/settings/settings-layout";
import {
  DeleteRowButton,
  EditRowButton,
  SortableList,
  SortableListRow,
} from "@/components/sortable-list";
import { Text } from "@/components/text";
import { Button } from "@/components/ui/button";
import { ORGANIZATION_LINK_LIMIT } from "@/shared/limits";
import {
  ORGANIZATION_LINK_LABELS,
  ORGANIZATION_LINK_PLATFORMS,
  organizationLinkInputSchema,
} from "@/shared/organization-links";
import type { OrganizationLink } from "@/shared/organization-links";
import { useValueAtOpen } from "@/hooks/use-value-at-open";
import { parseValidated } from "@/lib/schema-validator";

type LinkFormValues = z.input<typeof organizationLinkInputSchema>;

const platformOptions = ORGANIZATION_LINK_PLATFORMS.map((value) => ({
  value,
  label: ORGANIZATION_LINK_LABELS[value],
}));

function linkLabel(link: OrganizationLink) {
  return `${ORGANIZATION_LINK_LABELS[link.platform]} link ${link.url}`;
}

const emptyLink: LinkFormValues = { platform: "website", url: "" };

function LinkFormFields() {
  const form = useAppFormContext({ defaultValues: emptyLink });

  return (
    <>
      <form.AppField name="platform">
        {(field) => <field.SelectField label="Platform" options={platformOptions} />}
      </form.AppField>
      <form.AppField name="url">
        {(field) => (
          <form.Subscribe selector={(state) => state.values.platform}>
            {(platform) =>
              platform === "email" ? (
                <field.TextField
                  label="Email address"
                  inputMode="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  autoComplete="off"
                  placeholder="hello@example.com"
                  required
                />
              ) : (
                <field.TextField
                  label="URL"
                  type="url"
                  placeholder="https://example.com"
                  required
                />
              )
            }
          </form.Subscribe>
        )}
      </form.AppField>
    </>
  );
}

function LinkFormDialog({
  link,
  trigger,
  title,
  submitLabel,
  pendingLabel,
  errorLabel,
}: {
  link?: OrganizationLink;
  trigger: React.ReactElement;
  title: string;
  submitLabel: string;
  pendingLabel: string;
  errorLabel: string;
}) {
  const saveOrganizationLink = useMutation(api.organizations.saveOrganizationLink);
  const [open, setOpen] = useState(false);
  const opened = useValueAtOpen(open, link);

  return (
    <FormDialog<LinkFormValues>
      open={open}
      onOpenChange={setOpen}
      trigger={trigger}
      title={title}
      submitLabel={submitLabel}
      pendingLabel={pendingLabel}
      errorLabel={errorLabel}
      requireDirty={link !== undefined}
      defaultValues={opened ?? emptyLink}
      validators={{ onSubmit: organizationLinkInputSchema }}
      onSubmit={async ({ value }) => {
        await saveOrganizationLink({
          link: parseValidated(organizationLinkInputSchema, value),
          opened: opened && { platform: opened.platform, url: opened.url },
        });
      }}
    >
      <LinkFormFields />
    </FormDialog>
  );
}

function AddLinkButton({ disabled }: { disabled?: boolean }) {
  return (
    <LinkFormDialog
      trigger={
        <Button
          variant="outline"
          size="sm"
          disabled={disabled}
          title={
            disabled ? `An organisation can have up to ${ORGANIZATION_LINK_LIMIT} links` : undefined
          }
        >
          <PlusIcon />
          Add link
        </Button>
      }
      title="Add organisation link"
      submitLabel="Add link"
      pendingLabel="Adding…"
      errorLabel="Could not add the organisation link"
    />
  );
}

function LinkRow({
  link,
  handle,
  actions,
}: {
  link: OrganizationLink;
  handle?: ReactNode;
  actions: ReactNode;
}) {
  return (
    <SortableListRow handle={handle} actions={actions}>
      <span className="text-sm font-medium">{ORGANIZATION_LINK_LABELS[link.platform]}</span>
      <Text variant="muted" as="span" className="min-w-0 truncate" title={link.url}>
        {link.url}
      </Text>
    </SortableListRow>
  );
}

function LinkRowActions({ link }: { link: OrganizationLink }) {
  const removeOrganizationLink = useMutation(api.organizations.removeOrganizationLink);

  return (
    <>
      <LinkFormDialog
        link={link}
        trigger={<EditRowButton label={`Edit ${linkLabel(link)}`} />}
        title="Edit organisation link"
        submitLabel="Save changes"
        pendingLabel="Saving…"
        errorLabel="Could not save the organisation link"
      />
      <ActionConfirmationDialog
        title="Delete link?"
        description={
          <>
            This will remove the {ORGANIZATION_LINK_LABELS[link.platform]} link &ldquo;{link.url}
            &rdquo; from your public pages.
          </>
        }
        confirmLabel="Delete link"
        pendingLabel="Deleting…"
        errorLabel="Could not delete the organisation link"
        confirmVariant="destructive"
        onConfirm={async () => {
          await removeOrganizationLink({ id: link.id });
        }}
      >
        <DeleteRowButton label={`Delete ${linkLabel(link)}`} />
      </ActionConfirmationDialog>
    </>
  );
}

/** Editable, reorderable list of the Organisation's public links; Admins can add links up to the shared limit, edit, delete, and drag to reorder. */
export function OrganizationLinksSection({
  links,
  isAdmin,
}: {
  links: OrganizationLink[];
  isAdmin: boolean;
}) {
  const reorderOrganizationLinks = useMutation(api.organizations.reorderOrganizationLinks);

  return (
    <SettingsSection
      title="Organisation links"
      description="Links shown on your public pages."
      action={isAdmin ? <AddLinkButton disabled={links.length >= ORGANIZATION_LINK_LIMIT} /> : null}
    >
      {links.length > 0 ? (
        <SortableList
          items={links}
          getId={(link) => link.id}
          getLabel={linkLabel}
          disabled={!isAdmin}
          onReorder={async (ids) => {
            await reorderOrganizationLinks({ ids });
          }}
          errorLabel="Could not reorder the organisation links"
          renderItem={(link, handle) => (
            <LinkRow
              link={link}
              handle={handle}
              actions={isAdmin ? <LinkRowActions link={link} /> : null}
            />
          )}
          renderOverlay={(link, handle) => (
            <LinkRow
              link={link}
              handle={handle}
              actions={
                <>
                  <EditRowButton label="Edit link" />
                  <DeleteRowButton label="Delete link" />
                </>
              }
            />
          )}
        />
      ) : (
        <EmptyState
          bordered
          icon={LinkIcon}
          title="No organisation links yet"
          description={
            isAdmin ? "Add your website, social profiles or a public email address." : undefined
          }
          action={isAdmin ? <AddLinkButton /> : null}
        />
      )}
    </SettingsSection>
  );
}
