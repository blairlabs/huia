import { useCallback, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { useAppForm } from "@/components/forms/form";
import { UnsavedChangesGuard } from "@/components/forms/unsaved-changes-guard";
import { resetIfUnedited, useSyncedForm } from "@/hooks/use-synced-form";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { UploadDropzone, type CurrentPreview } from "@/components/ui/upload";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { EntityAvatar } from "@/components/entity-avatar";
import { resizeImage } from "@/lib/resize-image";
import { uploadFileWithWorkflow } from "@/lib/upload-workflow";
import { toastError } from "@/lib/toast";

// The client resizes to a small square first; the server then enforces the
// icon cap (512 KB) on the stored file, matching the organisation icon pipeline.
const AVATAR_SOURCE_MAX_BYTES = 5 * 1024 * 1024;

const profileSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
});

type ProfileValues = z.infer<typeof profileSchema>;

export function ProfileCard() {
  const user = useQuery(api.users.current);
  // Build the form only once the user has loaded, so its defaults are their
  // saved name rather than an empty placeholder.
  if (!user) return null;
  return <ProfileForm user={user} />;
}

function ProfileForm({ user }: { user: Doc<"users"> }) {
  const updateProfile = useMutation(api.users.updateProfile);
  const generateUploadUrl = useMutation(api.users.generateAvatarUploadUrl);
  const registerAvatarStorage = useMutation(api.users.registerAvatarStorage);
  const setAvatar = useMutation(api.users.setAvatar);
  const removeAvatar = useMutation(api.users.removeAvatar);
  const cleanupUpload = useMutation(api.users.cleanupAvatarUpload);
  const [uploading, setUploading] = useState(false);

  const form = useAppForm({
    defaultValues: { name: user.name ?? "" } satisfies ProfileValues,
    validators: { onSubmit: profileSchema },
    onSubmit: async ({ value }) => {
      try {
        const saved = profileSchema.parse(value);
        await updateProfile({ name: saved.name });
        resetIfUnedited(form, value, saved);
        toast.success("Profile saved");
      } catch (err) {
        toastError(err, "Could not save your profile");
      }
    },
  });

  useSyncedForm(form, user.updatedAt, user._id, () => ({ name: user.name ?? "" }));

  const handleFiles = useCallback(
    async (files: File[]) => {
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
          cleanup: ({ storageId }) => cleanupUpload({ storageId }),
        });
        toast.success("Photo updated");
      } catch (err) {
        toastError(err, "Could not upload your photo");
      } finally {
        setUploading(false);
      }
    },
    [cleanupUpload, generateUploadUrl, registerAvatarStorage, setAvatar],
  );

  const handleRemove = useCallback(async () => {
    try {
      await removeAvatar();
      toast.success("Photo removed");
    } catch (err) {
      toastError(err, "Could not remove your photo");
    }
  }, [removeAvatar]);

  const displayName = user.name ?? user.email;
  const preview: CurrentPreview | null = user.profilePictureUrl
    ? { url: user.profilePictureUrl, alt: `${displayName} photo` }
    : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Profile</CardTitle>
        <CardDescription>
          Your name and photo start from your sign-in account. Once you change them here, later
          sign-ins leave them alone.
        </CardDescription>
      </CardHeader>
      <form
        className="contents"
        onSubmit={(e) => {
          e.preventDefault();
          void form.handleSubmit();
        }}
      >
        <form.AppForm>
          <CardContent>
            <Stack gap={4}>
              <Stack gap={2}>
                <Text className="font-medium text-foreground">Photo</Text>
                <Stack gap={3} className="flex-row items-center">
                  <EntityAvatar
                    className="size-16"
                    seed={user.email}
                    name={displayName}
                    src={user.profilePictureUrl}
                  />
                  <div className="flex-1">
                    <UploadDropzone
                      accept="image/webp,image/png,image/jpeg"
                      maxBytes={AVATAR_SOURCE_MAX_BYTES}
                      disabled={uploading}
                      busy={uploading}
                      onUpload={handleFiles}
                      currentPreview={preview}
                      chooseLabel={preview ? "Change photo" : "Upload photo"}
                      onRemove={preview ? handleRemove : undefined}
                      aria-label="Upload profile photo"
                    />
                  </div>
                </Stack>
              </Stack>

              <form.AppField name="name">
                {(field) => <field.TextField id="profile-name" label="Name" required />}
              </form.AppField>

              <Stack gap={2}>
                <Text className="font-medium text-foreground">Email</Text>
                <Text variant="muted">{user.email}</Text>
                <Text variant="muted">
                  Your email comes from your sign-in account. Sign in with a different address to
                  change it.
                </Text>
              </Stack>
            </Stack>
          </CardContent>
          <CardFooter>
            <form.SubmitButton pendingLabel="Saving…" requireDirty requireNonEmpty={["name"]}>
              Save changes
            </form.SubmitButton>
          </CardFooter>
          <form.Subscribe selector={(state) => !state.isDefaultValue}>
            {(hasChanges) => (
              <UnsavedChangesGuard when={hasChanges} onDiscard={() => form.reset()} />
            )}
          </form.Subscribe>
        </form.AppForm>
      </form>
    </Card>
  );
}
