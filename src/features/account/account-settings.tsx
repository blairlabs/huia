import { userNameSchema } from "@/shared/users";
import { schemaValidator } from "@/lib/schema-validator";
import { useMutation } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { EntityAvatar } from "@/components/entity-avatar";
import { personAvatarSeed } from "@/lib/avatar-fallback";
import { SegmentedChoice } from "@/components/forms/segmented-choice";
import { AutoSaveInput } from "@/components/settings/auto-save-controls";
import {
  SettingsGroup,
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from "@/components/settings/settings-layout";
import { PageLoading } from "@/components/page-loading";
import { useTheme } from "@/components/theme-context";
import { Input } from "@/components/ui/input";
import { ImageSettingRow } from "@/components/settings/image-setting-row";
import { ConnectedAppsSection } from "@/features/account/connected-apps-section";
import { currentUserQuery } from "@/lib/convex-queries";
import { useOrg } from "@/lib/use-org";
import { aiAssistantsAllowed } from "@/shared/mcp";
import { resizeImage } from "@/lib/resize-image";
import { uploadFileWithWorkflow } from "@/lib/upload-workflow";
import { useImageSlot } from "@/hooks/use-image-slot";

const AVATAR_SOURCE_MAX_BYTES = 5 * 1024 * 1024;

const themeOptions = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
] as const;

function ProfilePhoto({ user }: { user: Doc<"users"> }) {
  const generateUploadUrl = useMutation(api.users.generateAvatarUploadUrl);
  const registerAvatarStorage = useMutation(api.users.registerAvatarStorage);
  const setAvatar = useMutation(api.users.setAvatar);
  const removeAvatar = useMutation(api.users.removeAvatar);
  const cleanupUpload = useMutation(api.users.cleanupAvatarUpload);
  const displayName = user.name ?? user.email;

  const { uploading, removing, handleFiles, handleRemove } = useImageSlot({
    upload: async (file) => {
      const resized = await resizeImage(file);
      const extension = resized.type === "image/png" ? "png" : "webp";

      const uploadFile = new File([resized], `avatar.${extension}`, {
        type: resized.type,
        lastModified: Date.now(),
      });

      await uploadFileWithWorkflow(uploadFile, {
        prepare: async () => {
          const upload = await generateUploadUrl();

          return { uploadUrl: upload.uploadUrl, context: upload };
        },
        commit: async ({ storageId, context }) => {
          await registerAvatarStorage({ uploadId: context.uploadId, storageId });
          await setAvatar({ uploadId: context.uploadId, storageId });
        },
        cleanup: async ({ storageId }) => {
          await cleanupUpload({ storageId });
        },
      });
    },
    remove: async () => {
      await removeAvatar();
    },
    messages: {
      uploaded: "Photo updated",
      uploadFailed: "Could not upload your photo",
      removed: "Photo removed",
      removeFailed: "Could not remove your photo",
    },
  });

  return (
    <ImageSettingRow
      label="Photo"
      preview={
        <EntityAvatar
          seed={personAvatarSeed(user)}
          name={displayName}
          src={user.profilePictureUrl}
          size={40}
        />
      }
      hasImage={Boolean(user.profilePictureUrl)}
      maxBytes={AVATAR_SOURCE_MAX_BYTES}
      uploading={uploading}
      removing={removing}
      onUpload={handleFiles}
      onRemove={handleRemove}
      uploadAriaLabel="Upload profile photo"
    />
  );
}

function ThemeChoice() {
  const { theme, setTheme } = useTheme();

  return (
    <SegmentedChoice
      aria-labelledby="theme-label"
      options={themeOptions}
      value={theme}
      onValueChange={setTheme}
    />
  );
}

const validateUserName = schemaValidator(userNameSchema);

export function ProfileSection({ user }: { user: Doc<"users"> }) {
  const updateProfile = useMutation(api.users.updateProfile);

  return (
    <SettingsSection title="Profile">
      <SettingsGroup>
        <ProfilePhoto user={user} />
        <SettingsRow label="Name" htmlFor="profile-name">
          <AutoSaveInput
            id="profile-name"
            value={user.name ?? ""}
            validate={validateUserName}
            errorLabel="Could not save your name"
            onSave={(name) => updateProfile({ name })}
          />
        </SettingsRow>
        <SettingsRow label="Email" htmlFor="profile-email">
          <Input
            id="profile-email"
            size="sm"
            type="email"
            value={user.email}
            readOnly
            className="bg-muted shadow-none before:hidden dark:bg-muted *:data-[slot=input]:text-muted-foreground"
          />
        </SettingsRow>
      </SettingsGroup>
    </SettingsSection>
  );
}

export function AccountSettings() {
  const { data: user } = useQuery(currentUserQuery());
  const { org } = useOrg();

  if (!user || !org) return <PageLoading label="Loading account settings" />;

  return (
    <SettingsPage
      title="Account"
      description="How you show up to your team, and how Huia looks to you."
    >
      <ProfileSection user={user} />

      <SettingsSection title="Appearance">
        <SettingsGroup>
          <SettingsRow label={<span id="theme-label">Theme</span>} control="compact">
            <ThemeChoice />
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>

      <ConnectedAppsSection timeZone={org.timeZone} assistantsAllowed={aiAssistantsAllowed(org)} />
    </SettingsPage>
  );
}
