import { useEffect, useId, useReducer, useRef, useState } from "react";
import type { ReactNode } from "react";
import { CloudUploadIcon, FileIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ButtonSizeProps, buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { getUserErrorMessage } from "@/lib/errors";
import { reportUnexpectedError } from "@/lib/error-tracking";
import { toastError } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { casesHandled } from "@/shared/defects";
import type { VariantProps } from "class-variance-authority";

type UploadVariant = NonNullable<VariantProps<typeof buttonVariants>["variant"]>;

/** Metadata for an already-stored image shown in `UploadDropzone` when no new file is selected. */
export type CurrentPreview = {
  url: string;
  alt: string;
  name?: string | null;
  contentType?: string | null;
  sizeBytes?: number | null;
};

type UploadValidationConfig = {
  accept: string;
  maxBytes: number;
  multiple?: boolean;
};

type UploadCommonProps = UploadValidationConfig & {
  disabled?: boolean;
  busy?: boolean;
  onUpload: (files: File[]) => Promise<void> | void;
};

type FilePreview = {
  file: File;
  url: string | null;
};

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

function acceptTokens(accept: string): string[] {
  return accept
    .split(",")
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean);
}

const ACCEPT_LABELS = new Map<string, string>([
  [".gif", "GIF"],
  [".jpeg", "JPEG"],
  [".jpg", "JPEG"],
  [".pdf", "PDF"],
  [".png", "PNG"],
  [".svg", "SVG"],
  [".webp", "WebP"],
  ["application/pdf", "PDF"],
  ["image/gif", "GIF"],
  ["image/jpeg", "JPEG"],
  ["image/png", "PNG"],
  ["image/svg+xml", "SVG"],
  ["image/webp", "WebP"],
  ["text/csv", "CSV"],
]);

const ACCEPT_LABEL_ORDER = new Map<string, number>([
  ["PNG", 10],
  ["JPEG", 20],
  ["WebP", 30],
  ["GIF", 40],
  ["SVG", 50],
  ["PDF", 60],
  ["CSV", 70],
]);

function titleCase(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function labelForAcceptToken(token: string): string {
  const known = ACCEPT_LABELS.get(token);

  if (known) return known;

  if (token.endsWith("/*")) return `${titleCase(token.slice(0, -2))} files`;

  if (token.startsWith(".")) return token.slice(1).toUpperCase();

  return token;
}

function formatReadableList(items: string[]): string {
  const [first] = items;

  if (first === undefined) return "files";

  if (items.length === 1) return first;

  if (items.length === 2) return `${items[0]} or ${items[1]}`;

  return `${items.slice(0, -1).join(", ")}, or ${items.at(-1)}`;
}

function acceptedLabelFor(accept: string): string {
  const labels = Array.from(new Set(acceptTokens(accept).map(labelForAcceptToken)));
  labels.sort(
    (a, b) =>
      (ACCEPT_LABEL_ORDER.get(a) ?? Number.MAX_SAFE_INTEGER) -
        (ACCEPT_LABEL_ORDER.get(b) ?? Number.MAX_SAFE_INTEGER) || a.localeCompare(b),
  );

  return formatReadableList(labels);
}

function extensionFor(file: File): string {
  const dotIndex = file.name.lastIndexOf(".");

  return dotIndex === -1 ? "" : file.name.slice(dotIndex).toLowerCase();
}

function acceptsFile(file: File, accept: string): boolean {
  const tokens = acceptTokens(accept);

  if (tokens.length === 0) return true;
  const type = file.type.toLowerCase();
  const extension = extensionFor(file);

  return tokens.some((token) => {
    if (token.startsWith(".")) return extension === token;

    if (token.endsWith("/*")) return type.startsWith(token.slice(0, -1));

    return type === token;
  });
}

function isImageFile(file: File): boolean {
  return file.type.startsWith("image/");
}

function validateFiles(files: File[], { accept, maxBytes, multiple }: UploadValidationConfig) {
  const errors: string[] = [];
  const selected = multiple ? files : files.slice(0, 1);
  const acceptedLabel = acceptedLabelFor(accept);

  if (!multiple && files.length > 1) {
    errors.push("Choose one file only.");
  }

  for (const file of selected) {
    if (!acceptsFile(file, accept)) {
      errors.push(`${file.name} must be ${acceptedLabel}. Choose another file.`);
    }

    if (file.size > maxBytes) {
      errors.push(
        `${file.name} must be ${formatBytes(maxBytes)} or smaller. Choose a smaller file.`,
      );
    }
  }

  return { files: errors.length === 0 ? selected : [], errors };
}

function useFilePreviews(files: File[]): FilePreview[] {
  const [previews, setPreviews] = useState<FilePreview[]>([]);

  useEffect(() => {
    const nextPreviews = files.map((file) => ({
      file,
      // oxlint-disable-next-line react-doctor/no-create-object-url-without-revoke -- the effect's cleanup revokes it.
      url: isImageFile(file) ? URL.createObjectURL(file) : null,
    }));

    // eslint-disable-next-line react/set-state-in-effect -- Object URLs are an external resource created and revoked for this file list.
    setPreviews(nextPreviews);

    return () => {
      for (const preview of nextPreviews) {
        if (preview.url) URL.revokeObjectURL(preview.url);
      }
    };
  }, [files]);

  return previews;
}

function UploadHelperText({ accept, maxBytes }: { accept: string; maxBytes: number }) {
  return (
    <Text variant="muted">
      {acceptedLabelFor(accept)}. Max {formatBytes(maxBytes)}.
    </Text>
  );
}

function UploadErrors({ errors }: { errors: string[] }) {
  if (errors.length === 0) return null;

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

function PreviewCard({
  url,
  alt,
  title,
  details,
  large,
}: {
  url: string | null;
  alt: string;
  title: string;
  details: string[];
  large?: boolean;
}) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-xl border bg-card shadow-xs/5",
        large ? "w-full" : "min-w-0",
      )}
    >
      <div
        className={cn(
          "flex items-center justify-center bg-muted/72",
          large ? "h-48 p-2" : "aspect-square",
        )}
      >
        {url ? (
          <img src={url} alt={alt} className="max-h-full max-w-full object-contain" />
        ) : (
          <FileIcon size={large ? 32 : 24} className="text-muted-foreground" />
        )}
      </div>
      <div className="min-w-0 border-t px-2 py-1.5">
        <p className="truncate text-xs font-medium">{title}</p>
        {details.length > 0 ? (
          <p className="truncate text-xs text-muted-foreground">{details.join(" · ")}</p>
        ) : null}
      </div>
    </div>
  );
}

function FilePreviewCard({ preview, large }: { preview: FilePreview; large?: boolean }) {
  const { file, url } = preview;

  return (
    <PreviewCard
      url={url}
      alt={file.name}
      title={file.name}
      details={[file.type || "Unknown type", formatBytes(file.size)]}
      large={large}
    />
  );
}

function FilePreviewList({ files }: { files: File[] }) {
  const previews = useFilePreviews(files);

  const [first] = previews;

  if (!first) return null;

  if (previews.length === 1) return <FilePreviewCard preview={first} large />;

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {previews.map((preview) => (
        <FilePreviewCard
          key={`${preview.file.name}-${preview.file.size}-${preview.file.lastModified}`}
          preview={preview}
        />
      ))}
    </div>
  );
}

function CurrentImagePreview({ preview }: { preview: CurrentPreview }) {
  return (
    <PreviewCard
      url={preview.url}
      alt={preview.alt}
      title={preview.name ?? "Current image"}
      details={[
        preview.contentType ?? "Image",
        ...(preview.sizeBytes ? [formatBytes(preview.sizeBytes)] : []),
      ]}
      large
    />
  );
}

const UPLOAD_FAILED_MESSAGE =
  "Could not confirm the upload. Check what was added, then add anything missing.";

const REMOVE_FAILED_MESSAGE = "Remove failed";

/** Runs `onUpload` and returns the widget event for its outcome, reporting unexpected rejections and showing only user-facing messages. */
export async function settleUpload(
  onUpload: UploadCommonProps["onUpload"],
  files: File[],
): Promise<UploadWidgetEvent> {
  try {
    await onUpload(files);

    return { type: "upload-succeeded" };
  } catch (cause) {
    reportUnexpectedError(cause);

    return { type: "upload-failed", message: getUserErrorMessage(cause, UPLOAD_FAILED_MESSAGE) };
  }
}

/** Runs `onRemove`, reporting an unexpected rejection and showing it as an error toast instead of leaving it unhandled. */
export async function settleRemove(onRemove: () => Promise<void> | void): Promise<void> {
  try {
    await onRemove();
  } catch (cause) {
    toastError(cause, REMOVE_FAILED_MESSAGE);
  }
}

type FileInputRef = { current: HTMLInputElement | null };

function resetFileInput(inputRef: FileInputRef) {
  if (inputRef.current) inputRef.current.value = "";
}

/** State machine union for file upload widgets: `"idle"`, `"selected"`, `"uploading"`, or `"error"`. */
export type UploadWidgetState =
  | { kind: "idle" }
  | { kind: "selected"; files: File[] }
  | { kind: "uploading"; files: File[] }
  | { kind: "error"; errors: string[] };

/** Events dispatched to `uploadWidgetReducer` during file selection, upload settlement, and reset. */
export type UploadWidgetEvent =
  | { type: "files-selected"; files: File[]; errors: string[] }
  | { type: "upload-started" }
  | { type: "upload-succeeded" }
  | { type: "upload-failed"; message: string }
  | { type: "reset-requested" };

/** UI-ready projection of `UploadWidgetState` exposing `selectedFiles`, `uploading`, and `errors`. */
export type UploadWidgetView = {
  selectedFiles: File[];
  uploading: boolean;
  errors: string[];
};

const EMPTY_FILES: File[] = [];

const EMPTY_ERRORS: string[] = [];

/** Returns the initial `"idle"` state for `uploadWidgetReducer`. */
export function initialUploadWidgetState(): UploadWidgetState {
  return { kind: "idle" };
}

/** Pure state transition function for file upload widgets; ignores start/finish events outside their expected states. */
export function uploadWidgetReducer(
  state: UploadWidgetState,
  event: UploadWidgetEvent,
): UploadWidgetState {
  switch (event.type) {
    case "files-selected":
      if (event.errors.length > 0) return { kind: "error", errors: event.errors };

      return event.files.length > 0 ? { kind: "selected", files: event.files } : { kind: "idle" };

    case "upload-started":
      return state.kind === "selected" ? { kind: "uploading", files: state.files } : state;

    case "upload-succeeded":
      return state.kind === "uploading" ? { kind: "idle" } : state;

    case "upload-failed":
      return state.kind === "uploading" ? { kind: "error", errors: [event.message] } : state;

    case "reset-requested":
      return { kind: "idle" };

    default:
      return casesHandled(event);
  }
}

/** Derives `selectedFiles`, `uploading`, and `errors` from an `UploadWidgetState` without exposing internal state variants. */
export function uploadWidgetView(state: UploadWidgetState): UploadWidgetView {
  switch (state.kind) {
    case "selected":
    case "uploading":
      return { selectedFiles: state.files, uploading: state.kind === "uploading", errors: [] };

    case "error":
      return { selectedFiles: EMPTY_FILES, uploading: false, errors: state.errors };

    case "idle":
      return { selectedFiles: EMPTY_FILES, uploading: false, errors: EMPTY_ERRORS };

    default:
      return casesHandled(state);
  }
}

function useUploadState({
  accept,
  maxBytes,
  multiple,
  disabled,
  onUpload,
  inputRef,
}: UploadCommonProps & { inputRef: FileInputRef }) {
  const [state, dispatch] = useReducer(uploadWidgetReducer, initialUploadWidgetState());
  const view = uploadWidgetView(state);

  function resetSelection() {
    dispatch({ type: "reset-requested" });
    resetFileInput(inputRef);
  }

  async function handleFiles(fileList: FileList | File[]) {
    if (disabled || view.uploading) return;

    const { files, errors } = validateFiles(Array.from(fileList), {
      accept,
      maxBytes,
      multiple,
    });

    dispatch({ type: "files-selected", files, errors });

    if (files.length === 0) {
      resetFileInput(inputRef);

      return;
    }

    dispatch({ type: "upload-started" });

    try {
      dispatch(await settleUpload(onUpload, files));
    } finally {
      resetFileInput(inputRef);
    }
  }

  return { ...view, handleFiles, resetSelection };
}

/**
 * Compact file-picker button that validates selections against `accept`, `maxBytes`, and `multiple` before calling `onUpload`.
 *
 * **Details**
 *
 * `renderButton` wraps the picker button, for example to keep other actions beside it, while the upload errors stay outside the wrapper.
 */
export function UploadButton({
  accept,
  maxBytes,
  multiple,
  disabled,
  busy,
  onUpload,
  children,
  variant = "outline",
  className,
  buttonClassName,
  showPreviews,
  renderButton,
  ...sizeAndName
}: UploadCommonProps &
  ButtonSizeProps & {
    children?: ReactNode;
    variant?: UploadVariant;
    className?: string;
    buttonClassName?: string;
    showPreviews?: boolean;
    renderButton?: (button: ReactNode) => ReactNode;
    "aria-label"?: string;
    "aria-labelledby"?: string;
  }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const externalDisabled = Boolean(disabled || busy);

  const { selectedFiles, uploading, errors, handleFiles } = useUploadState({
    accept,
    maxBytes,
    multiple,
    disabled: externalDisabled,
    busy,
    onUpload,
    inputRef,
  });

  const isBusy = busy || uploading;
  const isDisabled = disabled || isBusy;

  const button = (
    <Button
      type="button"
      variant={variant}
      size="sm"
      {...sizeAndName}
      className={buttonClassName}
      disabled={isDisabled}
      onClick={() => inputRef.current?.click()}
    >
      {isBusy ? <Spinner /> : (children ?? "Choose files")}
    </Button>
  );

  return (
    <Stack gap={2} className={className}>
      {renderButton ? renderButton(button) : button}
      {showPreviews ? <FilePreviewList files={selectedFiles} /> : null}
      <UploadErrors errors={errors} />
      <input
        ref={inputRef}
        type="file"
        accept={accept}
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

/** Drag-and-drop and click-to-browse upload area with optional `currentPreview`, file previews, and `onRemove` action. */
export function UploadDropzone({
  accept,
  maxBytes,
  multiple,
  disabled,
  busy,
  onUpload,
  currentPreview,
  chooseLabel = "Choose files",
  removeLabel = "Remove",
  onRemove,
  className,
  "aria-label": ariaLabel,
}: UploadCommonProps & {
  currentPreview?: CurrentPreview | null;
  chooseLabel?: string;
  removeLabel?: string;
  onRemove?: () => Promise<void> | void;
  className?: string;
  "aria-label"?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const helpId = useId();
  const externalDisabled = Boolean(disabled || busy);

  const { selectedFiles, uploading, errors, handleFiles, resetSelection } = useUploadState({
    accept,
    maxBytes,
    multiple,
    disabled: externalDisabled,
    busy,
    onUpload,
    inputRef,
  });

  const [dragActive, setDragActive] = useState(false);
  const isBusy = busy || uploading;
  const isDisabled = disabled || isBusy;

  function openPicker() {
    if (!isDisabled) inputRef.current?.click();
  }

  return (
    <Stack gap={2} className={className}>
      <div
        className={cn(
          "rounded-xl border border-dashed border-input bg-background p-4 ring-ring/24 transition-[background-color,border-color,box-shadow] outline-none dark:bg-input/32",
          dragActive && "border-ring bg-accent",
          isDisabled && "cursor-not-allowed opacity-64",
          !isDisabled &&
            "cursor-pointer hover:bg-accent/50 focus-visible:border-ring focus-visible:ring-[3px]",
        )}
        role="button"
        tabIndex={isDisabled ? -1 : 0}
        aria-describedby={helpId}
        aria-disabled={isDisabled}
        aria-label={ariaLabel}
        onClick={openPicker}
        onKeyDown={(event) => {
          if (event.currentTarget !== event.target) return;

          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openPicker();
          }
        }}
        onDragOver={(event) => {
          event.preventDefault();

          if (!isDisabled) setDragActive(true);
        }}
        onDragLeave={(event) => {
          const nextTarget = event.relatedTarget;

          if (nextTarget instanceof Node && event.currentTarget.contains(nextTarget)) return;

          setDragActive(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragActive(false);

          if (event.dataTransfer.files.length > 0) void handleFiles(event.dataTransfer.files);
        }}
      >
        <Stack gap={4}>
          <div className="flex flex-col items-center gap-3 text-center sm:flex-row sm:text-left">
            <span className="relative flex size-9 shrink-0 items-center justify-center rounded-md border bg-card text-foreground shadow-sm/5">
              {isBusy ? <Spinner /> : <CloudUploadIcon size={22} />}
            </span>
            <Stack gap={1} className="min-w-0 flex-1">
              <p className="text-sm font-medium">Choose files or drag and drop</p>
              <div id={helpId}>
                <UploadHelperText accept={accept} maxBytes={maxBytes} />
              </div>
            </Stack>
            <div className="flex shrink-0 gap-2">
              <Button
                type="button"
                size="sm"
                onClick={(event) => {
                  event.stopPropagation();
                  openPicker();
                }}
                disabled={isDisabled}
              >
                {chooseLabel}
              </Button>
              {onRemove ? (
                <Button
                  type="button"
                  variant="destructive-outline"
                  size="sm"
                  onClick={(event) => {
                    event.stopPropagation();
                    void settleRemove(onRemove);
                  }}
                  disabled={isDisabled}
                >
                  {removeLabel}
                </Button>
              ) : null}
            </div>
          </div>
          {selectedFiles.length > 0 ? (
            <Stack gap={2}>
              <Row className="justify-between">
                <Text variant="muted">
                  Selected {selectedFiles.length === 1 ? "file" : "files"}
                </Text>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
                  onClick={(event) => {
                    event.stopPropagation();
                    resetSelection();
                  }}
                  disabled={isBusy}
                >
                  <XIcon size={14} />
                  Reset
                </button>
              </Row>
              <FilePreviewList files={selectedFiles} />
            </Stack>
          ) : null}
          {selectedFiles.length === 0 && currentPreview ? (
            <CurrentImagePreview preview={currentPreview} />
          ) : null}
        </Stack>
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          multiple={multiple}
          className="hidden"
          aria-hidden="true"
          tabIndex={-1}
          onChange={(event) => {
            const files = event.target.files;

            if (files) void handleFiles(files);
          }}
        />
      </div>
      <UploadErrors errors={errors} />
    </Stack>
  );
}
