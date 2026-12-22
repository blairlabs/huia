import { userNameSchema } from "@/shared/users";
import { schemaValidator } from "@/lib/schema-validator";
import { useMutation } from "convex/react";
import { Data, Effect, Match, Result, Schema } from "effect";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { EntityAvatar } from "@/components/entity-avatar";
import { personAvatarSeed } from "@/lib/avatar-fallback";
import { SegmentedChoice } from "@/components/forms/segmented-choice";
import { AutoSaveImage, AutoSaveInput } from "@/components/settings/auto-save-controls";
import {
  SettingsGroup,
  SettingsPage,
  SettingsRow,
  SettingsSection,
} from "@/components/settings/settings-layout";
import { PageLoading } from "@/components/page-loading";
import { useTheme } from "@/components/theme-context";
import { Input } from "@/components/ui/input";
import { currentUserQuery } from "@/lib/convex-queries";
import type { SaveFailure } from "@/components/settings/auto-save-state";
import { tryConvexCall } from "@/lib/convex-refusal";
import { getUserErrorMessage } from "@/lib/errors";
import { imageResizeFailureMessage, RESIZE_IMAGE_MAX_BYTES, resizeImage } from "@/lib/resize-image";
import { runClientEffect } from "@/lib/run-client-effect";

const themeOptions = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
] as const;

const PHOTO_UPLOAD_FAILED = "Could not upload your photo. Try again.";

/** Expected failure when Convex refuses a profile photo with a user-facing error. */
class AvatarUploadRefused extends Data.TaggedError("AvatarUploadRefused")<{
  readonly operation: "uploadAvatar";
  readonly message: string;
  readonly cause: unknown;
}> {}

function ProfilePhoto({ user }: { user: Doc<"users"> }) {
  const uploadAvatar = useMutation(api.users.uploadAvatar);
  const removeAvatar = useMutation(api.users.removeAvatar);
  const displayName = user.name ?? user.email;

  async function uploadProfilePhoto(file: File) {
    const uploaded = await runClientEffect(
      Effect.gen(function* () {
        const photo = yield* resizeImage(file, { fileNameStem: "avatar" });
        const bytes = yield* Effect.promise(() => photo.arrayBuffer());

        yield* tryConvexCall(
          () => uploadAvatar({ bytes }),
          (cause) =>
            new AvatarUploadRefused({
              operation: "uploadAvatar",
              message: "Convex refused the profile photo upload",
              cause,
            }),
        );
      }),
    );

    if (Result.isSuccess(uploaded)) return;

    return Match.valueTags(uploaded.failure, {
      ImageResizeFailed: (failure): SaveFailure => {
        if (failure.reason === "Canvas") throw failure;

        if (failure.reason === "Encode")
          return { ok: false, message: PHOTO_UPLOAD_FAILED, cause: failure };

        return {
          ok: false,
          message: imageResizeFailureMessage(failure.operation, failure.reason),
        };
      },
      AvatarUploadRefused: (refused): SaveFailure => ({
        ok: false,
        message: getUserErrorMessage(refused.cause, PHOTO_UPLOAD_FAILED),
        cause: refused.cause,
      }),
    });
  }

  return (
    <SettingsRow
      label="Photo"
      control="image"
      leading={
        <EntityAvatar
          seed={personAvatarSeed(user)}
          name={displayName}
          src={user.profilePictureUrl}
          size={40}
        />
      }
    >
      <AutoSaveImage
        hasImage={Boolean(user.profilePictureUrl)}
        maxBytes={RESIZE_IMAGE_MAX_BYTES}
        onUpload={uploadProfilePhoto}
        onRemove={() => removeAvatar()}
        uploadErrorLabel={PHOTO_UPLOAD_FAILED}
        removeErrorLabel="Could not remove your photo. Try again."
        uploadAriaLabel="Upload profile photo"
      />
    </SettingsRow>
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

const validateUserName = schemaValidator(Schema.toStandardSchemaV1(userNameSchema));

/** Editable profile name and photo plus read-only email within the Account settings page. */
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
            errorLabel="Could not save your name. Try again."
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

/** Account settings page for the signed-in user's profile and appearance theme, showing a loading state until the user query resolves. */
export function AccountSettings() {
  const { data: user } = useQuery(currentUserQuery());

  if (!user) return <PageLoading label="Loading account settings" />;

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
    </SettingsPage>
  );
}
