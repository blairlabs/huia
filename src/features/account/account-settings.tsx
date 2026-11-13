import { useState } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { EntityAvatar } from "@/components/entity-avatar";
import { SegmentedChoice } from "@/components/forms/segmented-choice";
import { AutoSaveInput } from "@/components/settings/auto-save-controls";
import {
  SettingsGroup,
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from "@/components/settings/settings-layout";
import { SettingsPageSkeleton } from "@/components/settings/settings-skeleton";
import { useTheme } from "@/components/theme-provider";
import { Input } from "@/components/ui/input";
import { ImageSettingRow } from "@/components/settings/image-setting-row";
import { currentUserQuery } from "@/lib/convex-queries";
import { resizeImage } from "@/lib/resize-image";
import { toast, toastError } from "@/lib/toast";
import { uploadFileWithWorkflow } from "@/lib/upload-workflow";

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
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const displayName = user.name ?? user.email;

  async function handleFiles(files: File[]) {
    const file = files[0];

    if (!file) return;
    setUploading(true);

    try {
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
      toast.success("Photo updated");
    } catch (err) {
      toastError(err, "Could not upload your photo");
    } finally {
      setUploading(false);
    }
  }

  async function handleRemove() {
    setRemoving(true);

    try {
      await removeAvatar();
      toast.success("Photo removed");
    } catch (err) {
      toastError(err, "Could not remove your photo");
    } finally {
      setRemoving(false);
    }
  }

  return (
    <ImageSettingRow
      label="Photo"
      description="Square images look best."
      preview={
        <EntityAvatar seed={user._id} name={displayName} src={user.profilePictureUrl} size={40} />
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

export function ProfileSection({ user }: { user: Doc<"users"> }) {
  const updateProfile = useMutation(api.users.updateProfile);

  return (
    <SettingsSection
      title="Profile"
      description="Your name and photo start from your sign-in account. Once you change them here, later sign-ins leave them alone."
    >
      <SettingsGroup>
        <ProfilePhoto user={user} />
        <SettingsRow label="Name" htmlFor="profile-name">
          <AutoSaveInput
            id="profile-name"
            value={user.name ?? ""}
            validate={(value) => (value === "" ? "Name is required" : undefined)}
            errorLabel="Could not save your name"
            onSave={(name) => updateProfile({ name })}
          />
        </SettingsRow>
        <SettingsRow
          label="Email"
          htmlFor="profile-email"
          description="You sign in with this address."
        >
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

  if (!user) return <SettingsPageSkeleton sections={[3, 1]} />;

  return (
    <SettingsPage
      title="Account"
      description="How you show up to your team, and how Lectern looks to you."
    >
      <ProfileSection user={user} />

      <SettingsSection title="Appearance">
        <SettingsGroup>
          <SettingsRow label={<span id="theme-label">Theme</span>} control="compact">
            <ThemeChoice />
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>
    </SettingsPage>
  );
}
