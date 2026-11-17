import { toast, toastError } from "@/lib/toast";
import { useExclusiveTask } from "@/hooks/use-exclusive-task";

type ImageSlotOptions = {
  upload: (file: File) => Promise<void>;
  remove: () => Promise<void>;
  messages: { uploaded: string; uploadFailed: string; removed: string; removeFailed: string };
};

export function useImageSlot({ upload, remove, messages }: ImageSlotOptions) {
  const { state, run } = useExclusiveTask<{ kind: "uploading" } | { kind: "removing" }>();

  async function handleFiles(files: File[]) {
    const file = files[0];

    if (!file) return;

    await run({ kind: "uploading" }, async () => {
      try {
        await upload(file);
        toast.success(messages.uploaded);
      } catch (err) {
        toastError(err, messages.uploadFailed);
      }
    });
  }

  async function handleRemove() {
    await run({ kind: "removing" }, async () => {
      try {
        await remove();
        toast.success(messages.removed);
      } catch (err) {
        toastError(err, messages.removeFailed);
      }
    });
  }

  return {
    uploading: state.kind === "uploading",
    removing: state.kind === "removing",
    handleFiles,
    handleRemove,
  };
}
