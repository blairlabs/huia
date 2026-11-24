import {
  useId,
  type ChangeEvent,
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import type { JSONContent } from "@tiptap/react";
import {
  useCommitOnBlur,
  useDebouncedSave,
  useOptimisticSave,
  type FieldSaveOptions,
} from "@/components/settings/auto-save-hooks";
import { InlineFieldError } from "@/components/forms/field-errors";
import { DatePicker } from "@/components/date-picker";
import { RichTextEditor } from "@/components/rich-text/rich-text-editor";
import { ColorPicker } from "@/components/ui/color-picker";
import { Input } from "@/components/ui/input";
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
