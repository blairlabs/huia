import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import type { JSONContent } from "@tiptap/react";
import { useAutoSave } from "@/components/settings/auto-save";
import {
  initialCommitOnBlurState,
  initialDebouncedSaveState,
  transitionCommitOnBlur,
  transitionDebouncedSave,
} from "@/components/settings/auto-save-field-state";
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

const DEBOUNCED_SAVE_MS = 700;

export type SaveCompletion = Promise<null | void>;

type SaveOptions<T> = {
  onSave: (value: T) => SaveCompletion;
  errorLabel: string;
  validate?: (value: T) => string | undefined;
  equals?: (a: T, b: T) => boolean;
};

function sameValue<T>(a: T, b: T) {
  return Object.is(a, b);
}

export function useCommitOnBlur<T>(
  value: T,
  {
    onSave,
    errorLabel,
    validate,
    equals = sameValue,
    normalize,
  }: SaveOptions<T> & {
    normalize?: (value: T) => T;
  },
) {
  const save = useAutoSave();
  const rules = { equals, validate };
  const [state, setState] = useState(() => initialCommitOnBlurState(value));

  if (!equals(state.synced, value)) {
    setState(transitionCommitOnBlur(state, { type: "server-value-changed", value }, rules).state);
  }

  async function commit(next: T = state.draft) {
    const transition = transitionCommitOnBlur(
      state,
      { type: "commit-requested", draft: next, value: normalize ? normalize(next) : next },
      rules,
    );

    setState(transition.state);

    for (const effect of transition.effects ?? []) {
      const result = await save(() => onSave(effect.value), { errorLabel, inlineError: true });

      setState(
        (current) => transitionCommitOnBlur(current, { type: "save-settled", result }, rules).state,
      );
    }
  }

  return {
    draft: state.draft,
    error: state.error,
    change: (next: T) =>
      setState(
        (current) =>
          transitionCommitOnBlur(current, { type: "draft-changed", value: next }, rules).state,
      ),
    commit,
    revert: () =>
      setState((current) => transitionCommitOnBlur(current, { type: "reverted" }, rules).state),
  };
}

function useDebouncedSave<T>(
  value: T,
  { onSave, errorLabel, validate, equals = sameValue }: SaveOptions<T>,
) {
  const save = useAutoSave();
  const rules = { equals, validate };
  const [state, setState] = useState(() => initialDebouncedSaveState(value));
  const timerRef = useRef<number | undefined>(undefined);
  const flushRef = useRef<(() => void) | undefined>(undefined);

  if (!equals(state.synced, value)) {
    setState(transitionDebouncedSave(state, { type: "server-value-changed", value }, rules).state);
  }

  useEffect(
    () => () => {
      window.clearTimeout(timerRef.current);
      flushRef.current?.();
    },
    [],
  );

  function change(next: T) {
    const transition = transitionDebouncedSave(
      state,
      { type: "draft-changed", value: next },
      rules,
    );

    setState(transition.state);
    window.clearTimeout(timerRef.current);
    flushRef.current = undefined;

    for (const effect of transition.effects ?? []) {
      const flush = () => {
        flushRef.current = undefined;
        void (async () => {
          const result = await save(() => onSave(effect.value), { errorLabel });

          setState(
            (current) =>
              transitionDebouncedSave(
                current,
                { type: "save-settled", version: effect.version, result },
                rules,
              ).state,
          );
        })();
      };

      flushRef.current = flush;
      timerRef.current = window.setTimeout(flush, DEBOUNCED_SAVE_MS);
    }
  }

  return { draft: state.draft, error: state.error, change };
}

function useOptimisticSave<T>(value: T, { onSave, errorLabel }: SaveOptions<T>) {
  const save = useAutoSave();
  const [optimistic, setOptimistic] = useState<{ value: T } | null>(null);

  async function change(next: T) {
    setOptimistic({ value: next });
    await save(() => onSave(next), { errorLabel });
    setOptimistic(null);
  }

  return { current: optimistic ? optimistic.value : value, change };
}

function InlineError({ id, message }: { id: string; message?: string }) {
  return message ? (
    <p id={id} className="text-xs text-destructive-foreground">
      {message}
    </p>
  ) : null;
}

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
}: InputProps & SaveOptions<string> & { value: string; trim?: boolean; prefix?: string }) {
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
      <InlineError id={errorId} message={error} />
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
  SaveOptions<string> & { value: string }) {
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
      <InlineError id={errorId} message={error} />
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
}: SaveOptions<number | null> & {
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
      <InlineError id={errorId} message={error} />
    </div>
  );
}

export function AutoSaveSwitch({
  id,
  checked,
  onSave,
  errorLabel,
  disabled,
}: SaveOptions<boolean> & { id?: string; checked: boolean; disabled?: boolean }) {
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
}: SaveOptions<TValue> & {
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
}: SaveOptions<string> & { id?: string; value: string; min?: string; disabled?: boolean }) {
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
      <InlineError id={errorId} message={error} />
    </div>
  );
}

export function AutoSaveRichText({
  value,
  onSave,
  errorLabel,
  validate,
  disabled,
}: SaveOptions<JSONContent | undefined> & { value: JSONContent | undefined; disabled?: boolean }) {
  const errorId = useId();

  const { draft, error, change } = useDebouncedSave(value, {
    onSave,
    errorLabel,
    validate,
    equals: (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null),
  });

  return (
    <div className="flex w-full flex-col gap-1.5" aria-describedby={error ? errorId : undefined}>
      <RichTextEditor value={draft} onChange={change} disabled={disabled} />
      <InlineError id={errorId} message={error} />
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
}: SaveOptions<string> & {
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
