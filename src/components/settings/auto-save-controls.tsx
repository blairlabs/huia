import { useId } from "react";
import type { ChangeEvent, ComponentProps, KeyboardEvent, ReactNode } from "react";
import type { JSONContent } from "@tiptap/react";
import {
  useCommitOnBlur,
  useDebouncedSave,
  useOptimisticSave,
} from "@/components/settings/auto-save-hooks";
import type { FieldSaveOptions } from "@/components/settings/auto-save-hooks";
import { useAutoSave } from "@/components/settings/auto-save-state";
import type { SaveCompletion } from "@/components/settings/auto-save-state";
import { InlineFieldError } from "@/components/forms/field-errors";
import { DatePicker } from "@/components/date-picker";
import { Row } from "@/components/layout";
import { RichTextEditor } from "@/components/rich-text/rich-text-editor";
import { Button } from "@/components/ui/button";
import { ColorPicker } from "@/components/ui/color-picker";
import { Input } from "@/components/ui/input";
import { UploadButton } from "@/components/ui/upload";
import { useExclusiveTask } from "@/hooks/use-exclusive-task";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@/components/ui/input-group";
import {
  NumberField,
  NumberFieldDecrement,
  NumberFieldGroup,
  NumberFieldIncrement,
  NumberFieldInput,
} from "@/components/ui/number-field";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { APP_LOCALE } from "@/shared/locale";
import { cn } from "@/lib/utils";

type InputProps = Omit<
  ComponentProps<typeof Input>,
  "value" | "onChange" | "onBlur" | "onKeyDown" | "aria-invalid"
>;

/** Text input bound to the auto-save context that trims by default, commits on blur or Enter, and reverts on Escape. */
export function AutoSaveInput({
  value,
  onSave,
  errorLabel,
  validate,
  trim = true,
  prefix,
  className,
  ...props
}: InputProps & FieldSaveOptions<string> & { value: string; trim?: boolean; prefix?: string }) {
  const errorId = useId();

  const { draft, error, change, commit, revert } = useCommitOnBlur(value, {
    onSave,
    errorLabel,
    validate,
    normalize: trim ? (next) => next.trim() : undefined,
  });

  const inputProps = {
    size: "sm" as const,
    value: draft,
    onChange: (event: ChangeEvent<HTMLInputElement>) => change(event.target.value),
    onBlur: () => void commit(),
    onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Enter") {
        event.preventDefault();
        event.currentTarget.blur();
      }

      if (event.key === "Escape") revert();
    },
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? errorId : undefined,
    ...props,
  };

  return (
    <div className={cn("flex w-full flex-col gap-1.5", className)}>
      {prefix ? (
        <InputGroup className="[&_input]:ps-0.5!">
          <InputGroupAddon>
            <InputGroupText>{prefix}</InputGroupText>
          </InputGroupAddon>
          <InputGroupInput {...inputProps} />
        </InputGroup>
      ) : (
        <Input {...inputProps} />
      )}
      <InlineFieldError id={errorId} message={error} />
    </div>
  );
}

/** Multi-line textarea bound to the auto-save context that trims and commits on blur with inline error display. */
export function AutoSaveTextarea({
  value,
  onSave,
  errorLabel,
  validate,
  ...props
}: Omit<ComponentProps<typeof Textarea>, "value" | "onChange" | "onBlur" | "aria-invalid"> &
  FieldSaveOptions<string> & { value: string }) {
  const errorId = useId();

  const { draft, error, change, commit } = useCommitOnBlur(value, {
    onSave,
    errorLabel,
    validate,
    normalize: (next) => next.trim(),
  });

  return (
    <div className="flex w-full flex-col gap-1.5">
      <Textarea
        value={draft}
        onChange={(event) => change(event.target.value)}
        onBlur={() => void commit()}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        {...props}
      />
      <InlineFieldError id={errorId} message={error} />
    </div>
  );
}

/** Numeric field bound to the auto-save context for nullable numbers that commits on value commit or Enter with inline error display. */
export function AutoSaveNumber({
  id,
  value,
  onSave,
  errorLabel,
  validate,
  min,
  max,
  step,
  format,
  placeholder,
  disabled,
  "aria-label": ariaLabel,
}: FieldSaveOptions<number | null> & {
  id?: string;
  value: number | null;
  min?: number;
  max?: number;
  step?: number;
  format?: Intl.NumberFormatOptions;
  placeholder?: string;
  disabled?: boolean;
  "aria-label"?: string;
}) {
  const errorId = useId();

  const { draft, error, change, commit } = useCommitOnBlur(value, {
    onSave,
    errorLabel,
    validate,
  });

  return (
    <div className="flex w-full flex-col gap-1.5">
      <NumberField
        id={id}
        size="sm"
        locale={APP_LOCALE}
        value={draft}
        onValueChange={(next) => change(next)}
        onValueCommitted={(next) => void commit(next)}
        min={min}
        max={max}
        step={step}
        format={format}
        disabled={disabled}
      >
        <NumberFieldGroup>
          <NumberFieldDecrement />
          <NumberFieldInput
            placeholder={placeholder}
            aria-label={ariaLabel}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
          />
          <NumberFieldIncrement />
        </NumberFieldGroup>
      </NumberField>
      <InlineFieldError id={errorId} message={error} />
    </div>
  );
}

/** Toggle switch bound to the auto-save context that applies optimistic state and saves immediately on change. */
export function AutoSaveSwitch({
  id,
  checked,
  onSave,
  errorLabel,
  disabled,
}: FieldSaveOptions<boolean> & { id?: string; checked: boolean; disabled?: boolean }) {
  const { current, change } = useOptimisticSave(checked, { onSave, errorLabel });

  return (
    <Switch
      id={id}
      checked={current}
      disabled={disabled}
      onCheckedChange={(next) => void change(next)}
    />
  );
}

/** Select control bound to the auto-save context that optimistically updates and saves when a different valid option is chosen. */
export function AutoSaveSelect<TValue extends string>({
  id,
  value,
  options,
  onSave,
  errorLabel,
  disabled,
  placeholder = "Select…",
}: FieldSaveOptions<TValue> & {
  id?: string;
  value: TValue;
  options: ReadonlyArray<{ value: TValue; label: string }>;
  disabled?: boolean;
  placeholder?: string;
}) {
  const { current, change } = useOptimisticSave(value, { onSave, errorLabel });

  return (
    <Select
      items={options}
      value={current}
      disabled={disabled}
      onValueChange={(next) => {
        const option = options.find((candidate) => candidate.value === next);

        if (option && option.value !== current) void change(option.value);
      }}
    >
      <SelectTrigger id={id} size="sm" className="w-full">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectPopup align="end">
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}

/** Date picker bound to the auto-save context that validates and commits immediately on selection with inline error display. */
export function AutoSaveDate({
  id,
  value,
  onSave,
  errorLabel,
  validate,
  min,
  disabled,
}: FieldSaveOptions<string> & { id?: string; value: string; min?: string; disabled?: boolean }) {
  const errorId = useId();

  const { draft, error, change, commit } = useCommitOnBlur(value, {
    onSave,
    errorLabel,
    validate,
  });

  return (
    <div className="flex w-full flex-col gap-1.5">
      <DatePicker
        id={id}
        size="sm"
        value={draft}
        min={min}
        disabled={disabled}
        invalid={Boolean(error)}
        onValueChange={(next) => {
          change(next);
          void commit(next);
        }}
      />
      <InlineFieldError id={errorId} message={error} />
    </div>
  );
}

/** Rich text editor bound to the auto-save context that compares serialized content and saves debounced changes with inline error display. */
export function AutoSaveRichText({
  value,
  onSave,
  errorLabel,
  validate,
  disabled,
  "aria-labelledby": ariaLabelledBy,
}: FieldSaveOptions<JSONContent | undefined> & {
  value: JSONContent | undefined;
  disabled?: boolean;
  "aria-labelledby"?: string;
}) {
  const errorId = useId();

  const { draft, error, change } = useDebouncedSave(value, {
    onSave,
    errorLabel,
    validate,
    equals: (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null),
  });

  return (
    <div className="flex w-full flex-col gap-1.5">
      <RichTextEditor
        value={draft}
        onChange={change}
        disabled={disabled}
        invalid={Boolean(error)}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={error ? errorId : undefined}
      />
      <InlineFieldError id={errorId} message={error} />
    </div>
  );
}

/** Colour picker bound to the auto-save context that saves debounced changes and optionally renders a preview from the draft value. */
export function AutoSaveColor({
  id,
  value,
  onSave,
  errorLabel,
  disabled,
  fallbackColor,
  swatchAriaLabel,
  hexAriaLabel,
  renderPreview,
}: FieldSaveOptions<string> & {
  id?: string;
  value: string;
  disabled?: boolean;
  fallbackColor?: string;
  swatchAriaLabel?: string;
  hexAriaLabel?: string;
  renderPreview?: (draft: string) => ReactNode;
}) {
  const { draft, change } = useDebouncedSave(value, { onSave, errorLabel });

  return (
    <div className="flex w-full flex-col gap-3">
      <ColorPicker
        id={id}
        value={draft}
        onChange={change}
        disabled={disabled}
        fallbackColor={fallbackColor}
        swatchAriaLabel={swatchAriaLabel}
        hexAriaLabel={hexAriaLabel}
      />
      {renderPreview?.(draft)}
    </div>
  );
}

const IMAGE_ACCEPT = "image/webp,image/png,image/jpeg";

/**
 * Image upload and removal control bound to the auto-save context that prevents concurrent upload or remove operations.
 *
 * **Details**
 *
 * Render it as the child of a `SettingsRow` with `control="image"`: its buttons and the upload widget's error
 * list (`role="alert"`) are placed directly in that row's wrapping flex line, so the buttons stay together beside
 * the label (or on their own line when they don't fit) and the error spans the full row under them.
 */
export function AutoSaveImage({
  hasImage,
  maxBytes,
  disabled,
  onUpload,
  onRemove,
  uploadErrorLabel,
  removeErrorLabel,
  uploadAriaLabel,
}: {
  hasImage: boolean;
  maxBytes: number;
  disabled?: boolean;
  onUpload: (file: File) => SaveCompletion;
  onRemove: () => SaveCompletion;
  uploadErrorLabel: string;
  removeErrorLabel: string;
  uploadAriaLabel: string;
}) {
  const save = useAutoSave();
  const { state, run } = useExclusiveTask<{ kind: "uploading" } | { kind: "removing" }>();
  const uploading = state.kind === "uploading";
  const removing = state.kind === "removing";

  async function handleFiles(files: File[]) {
    const file = files[0];

    if (!file) return;

    await run({ kind: "uploading" }, async () => {
      await save(() => onUpload(file), { errorLabel: uploadErrorLabel });
    });
  }

  async function handleRemove() {
    await run({ kind: "removing" }, async () => {
      await save(() => onRemove(), { errorLabel: removeErrorLabel });
    });
  }

  return (
    <UploadButton
      accept={IMAGE_ACCEPT}
      maxBytes={maxBytes}
      busy={uploading}
      disabled={disabled || removing}
      onUpload={handleFiles}
      aria-label={uploadAriaLabel}
      className="contents [&>[role=alert]]:basis-full"
      renderButton={(button) => (
        <Row className="ml-auto shrink-0">
          {hasImage ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={disabled || removing || uploading}
              onClick={() => void handleRemove()}
            >
              {removing ? "Removing…" : "Remove"}
            </Button>
          ) : null}
          {button}
        </Row>
      )}
    >
      {hasImage ? "Replace" : "Upload"}
    </UploadButton>
  );
}
