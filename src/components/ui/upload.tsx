import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { ButtonSizeProps } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Stack } from "@/components/layout";
import { getUserErrorMessage } from "@/lib/errors";
import { reportUnexpectedError } from "@/lib/error-tracking";
import { ALLOWED_IMAGE_MIME_TYPES } from "@/shared/image-bytes";

/** Address and alt text of an already-stored image. */
export type CurrentPreview = {
  url: string;
  alt: string;
};

type UploadLimits = {
  maxBytes: number;
  multiple?: boolean;
};

type OnUpload = (files: File[]) => Promise<void> | void;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KiB", "MiB", "GiB"];
  let value = bytes / 1024;
  let unit = units[0];

  for (let index = 1; index < units.length && value >= 1024; index += 1) {
    value /= 1024;
    unit = units[index];
  }

  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${unit}`;
}

function validateFiles(files: File[], { maxBytes, multiple }: UploadLimits) {
  const errors: string[] = [];
  const selected = multiple ? files : files.slice(0, 1);

  if (!multiple && files.length > 1) {
    errors.push("Choose one file only.");
  }

  for (const file of selected) {
    if (!ALLOWED_IMAGE_MIME_TYPES.has(file.type)) {
      errors.push(`${file.name} must be PNG, JPEG, or WebP. Choose another file.`);
    }

    if (file.size > maxBytes) {
      errors.push(
        `${file.name} must be ${formatBytes(maxBytes)} or smaller. Choose a smaller file.`,
      );
    }
  }

  return { files: errors.length === 0 ? selected : [], errors };
}

function UploadErrors({ errors }: { errors: string[] }) {
  return (
    <Stack gap={1} role="alert">
      {errors.map((error) => (
        <p key={error} className="text-sm text-pretty wrap-anywhere text-destructive-foreground">
          {error}
        </p>
      ))}
    </Stack>
  );
}

const UPLOAD_FAILED_MESSAGE =
  "Could not confirm the upload. Check what was added, then add anything missing.";

type UploadState = { kind: "idle" } | { kind: "uploading" } | { kind: "error"; errors: string[] };

/** Runs `onUpload` and returns the widget state for its outcome, reporting unexpected rejections and showing only user-facing messages. */
export async function settleUpload(onUpload: OnUpload, files: File[]): Promise<UploadState> {
  try {
    await onUpload(files);

    return { kind: "idle" };
  } catch (cause) {
    reportUnexpectedError(cause);

    return { kind: "error", errors: [getUserErrorMessage(cause, UPLOAD_FAILED_MESSAGE)] };
  }
}

/**
 * Compact image picker button that validates selections against the supported image types, `maxBytes`, and `multiple` before calling `onUpload`.
 *
 * **Details**
 *
 * `renderButton` wraps the picker button, for example to keep other actions beside it, while the upload errors stay outside the wrapper.
 */
export function UploadButton({
  maxBytes,
  multiple,
  disabled,
  busy,
  onUpload,
  children,
  className,
  buttonClassName,
  renderButton,
  ...sizeAndName
}: UploadLimits &
  ButtonSizeProps & {
    disabled?: boolean;
    busy?: boolean;
    onUpload: OnUpload;
    children: ReactNode;
    className?: string;
    buttonClassName?: string;
    renderButton?: (button: ReactNode) => ReactNode;
    "aria-label"?: string;
    "aria-labelledby"?: string;
  }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<UploadState>({ kind: "idle" });
  const isBusy = busy || state.kind === "uploading";
  const isDisabled = disabled || isBusy;

  function resetFileInput() {
    if (inputRef.current) inputRef.current.value = "";
  }

  async function handleFiles(fileList: FileList) {
    if (isDisabled) return;

    const { files, errors } = validateFiles(Array.from(fileList), { maxBytes, multiple });

    if (files.length === 0) {
      setState(errors.length > 0 ? { kind: "error", errors } : { kind: "idle" });
      resetFileInput();

      return;
    }

    setState({ kind: "uploading" });
    setState(await settleUpload(onUpload, files));
    resetFileInput();
  }

  const button = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      {...sizeAndName}
      className={buttonClassName}
      disabled={isDisabled}
      onClick={() => inputRef.current?.click()}
    >
      {isBusy ? <Spinner /> : children}
    </Button>
  );

  return (
    <Stack gap={2} className={className}>
      {renderButton ? renderButton(button) : button}
      {state.kind === "error" ? <UploadErrors errors={state.errors} /> : null}
      <input
        ref={inputRef}
        type="file"
        accept={[...ALLOWED_IMAGE_MIME_TYPES].join(",")}
        multiple={multiple}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          const files = event.target.files;

          if (files) void handleFiles(files);
        }}
      />
    </Stack>
  );
}
