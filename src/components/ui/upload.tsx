import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon, CloudUploadIcon, File01Icon } from "@hugeicons/core-free-icons";
import { Button, type buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { cn } from "@/lib/utils";
import type { VariantProps } from "class-variance-authority";

type UploadSize = NonNullable<VariantProps<typeof buttonVariants>["size"]>;
type UploadVariant = NonNullable<VariantProps<typeof buttonVariants>["variant"]>;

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

const ACCEPT_LABELS: Record<string, string> = {
  ".gif": "GIF",
  ".jpeg": "JPEG",
  ".jpg": "JPEG",
  ".pdf": "PDF",
  ".png": "PNG",
  ".svg": "SVG",
  ".webp": "WebP",
  "application/pdf": "PDF",
  "image/gif": "GIF",
  "image/jpeg": "JPEG",
  "image/png": "PNG",
  "image/svg+xml": "SVG",
  "image/webp": "WebP",
  "text/csv": "CSV",
};

const ACCEPT_LABEL_ORDER: Record<string, number> = {
  PNG: 10,
  JPEG: 20,
  WebP: 30,
  GIF: 40,
  SVG: 50,
  PDF: 60,
  CSV: 70,
};

function titleCase(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function labelForAcceptToken(token: string): string {
  const known = ACCEPT_LABELS[token];
  if (known) return known;
  if (token.endsWith("/*")) return `${titleCase(token.slice(0, -2))} files`;
  if (token.startsWith(".")) return token.slice(1).toUpperCase();
  return token;
}

function formatReadableList(items: string[]): string {
  if (items.length === 0) return "files";
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} or ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, or ${items.at(-1)}`;
}

function acceptedLabelFor(accept: string): string {
  const labels = Array.from(new Set(acceptTokens(accept).map(labelForAcceptToken)));
  labels.sort(
    (a, b) =>
      (ACCEPT_LABEL_ORDER[a] ?? Number.MAX_SAFE_INTEGER) -
        (ACCEPT_LABEL_ORDER[b] ?? Number.MAX_SAFE_INTEGER) || a.localeCompare(b),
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

function validateFiles(
  files: File[],
  { accept, maxBytes, multiple }: UploadValidationConfig,
): { files: File[]; errors: string[] } {
  const errors: string[] = [];
  const selected = multiple ? files : files.slice(0, 1);
  const acceptedLabel = acceptedLabelFor(accept);

  if (!multiple && files.length > 1) {
    errors.push("Choose one file only.");
  }

  for (const file of selected) {
    if (!acceptsFile(file, accept)) {
      errors.push(`${file.name} must be ${acceptedLabel}.`);
    }
    if (file.size > maxBytes) {
      errors.push(`${file.name} must be ${formatBytes(maxBytes)} or smaller.`);
    }
  }

  return { files: errors.length === 0 ? selected : [], errors };
}

function useFilePreviews(files: File[]): FilePreview[] {
  const [previews, setPreviews] = useState<FilePreview[]>([]);

  useEffect(() => {
    const nextPreviews = files.map((file) => ({
      file,
      url: isImageFile(file) ? URL.createObjectURL(file) : null,
    }));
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
        <p key={error} className="text-sm text-destructive">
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
      className={cn("overflow-hidden rounded-lg border bg-muted/30", large ? "w-full" : "min-w-0")}
    >
      <div
        className={cn(
          "flex items-center justify-center bg-background",
          large ? "h-48 p-2" : "aspect-square",
        )}
      >
        {url ? (
          // Never scale past natural size: icons and avatars are stored small and
          // blur when stretched to fill the box.
          <img src={url} alt={alt} className="max-h-full max-w-full object-contain" />
        ) : (
          <HugeiconsIcon
            icon={File01Icon}
            size={large ? 32 : 24}
            className="text-muted-foreground"
          />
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
  if (previews.length === 0) return null;
  if (previews.length === 1) return <FilePreviewCard preview={previews[0]} large />;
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

async function messageFromUploadError(err: unknown): Promise<string> {
  if (err instanceof Error && err.message) return err.message;
  return "Upload failed";
}

type FileInputRef = { current: HTMLInputElement | null };

function resetFileInput(inputRef: FileInputRef) {
  if (inputRef.current) inputRef.current.value = "";
}

function useUploadState({
  accept,
  maxBytes,
  multiple,
  disabled,
  onUpload,
  inputRef,
}: UploadCommonProps & { inputRef: FileInputRef }) {
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  function resetSelection() {
    setSelectedFiles([]);
    setErrors([]);
    resetFileInput(inputRef);
  }

  async function handleFiles(fileList: FileList | File[]) {
    if (disabled || uploading) return;

    const { files, errors: validationErrors } = validateFiles(Array.from(fileList), {
      accept,
      maxBytes,
      multiple,
    });
    setErrors(validationErrors);
    setSelectedFiles(files);
    if (files.length === 0) {
      resetFileInput(inputRef);
      return;
    }

    setUploading(true);
    try {
      await onUpload(files);
      setSelectedFiles([]);
    } catch (err) {
      setErrors([await messageFromUploadError(err)]);
      setSelectedFiles([]);
    } finally {
      setUploading(false);
      resetFileInput(inputRef);
    }
  }

  return { selectedFiles, uploading, errors, handleFiles, resetSelection };
}

export function UploadButton({
  accept,
  maxBytes,
  multiple,
  disabled,
  busy,
  onUpload,
  children,
  variant = "outline",
  size = "sm",
  className,
  buttonClassName,
  showPreviews,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
}: UploadCommonProps & {
  children?: ReactNode;
  variant?: UploadVariant;
  size?: UploadSize;
  className?: string;
  buttonClassName?: string;
  showPreviews?: boolean;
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
  const isBusy = Boolean(busy || uploading);
  const isDisabled = Boolean(disabled || isBusy);

  return (
    <Stack gap={2} className={className}>
      <Button
        type="button"
        variant={variant}
        size={size}
        className={buttonClassName}
        disabled={isDisabled}
        onClick={() => inputRef.current?.click()}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
      >
        {isBusy ? <Spinner /> : (children ?? "Choose files")}
      </Button>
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
  const isBusy = Boolean(busy || uploading);
  const isDisabled = Boolean(disabled || isBusy);

  function openPicker() {
    if (!isDisabled) inputRef.current?.click();
  }

  return (
    <Stack gap={2} className={className}>
      <div
        className={cn(
          "rounded-xl border border-dashed bg-transparent p-4 transition-colors outline-none",
          dragActive && "border-primary",
          isDisabled && "cursor-not-allowed opacity-60",
          !isDisabled &&
            "cursor-pointer focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
        )}
        // The drop zone also holds a file input and a remove control, which cannot nest in a <button>.
        // eslint-disable-next-line jsx-a11y/prefer-tag-over-role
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
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
              {isBusy ? <Spinner /> : <HugeiconsIcon icon={CloudUploadIcon} size={22} />}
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
                  variant="destructive"
                  size="sm"
                  onClick={(event) => {
                    event.stopPropagation();
                    void onRemove();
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
                  <HugeiconsIcon icon={Cancel01Icon} size={14} />
                  Reset
                </button>
              </Row>
              <FilePreviewList files={selectedFiles} />
            </Stack>
          ) : currentPreview ? (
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
