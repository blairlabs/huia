"use client";

import { Slider as SliderPrimitive } from "@base-ui/react/slider";
import { Result } from "effect";
import { PipetteIcon } from "lucide-react";
import type * as React from "react";
import { useId, useRef, useState, useSyncExternalStore } from "react";
import { Row } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  hexToHsl,
  hexToHsv,
  hslToHex,
  hsvToHex,
  parseHexColor,
  rgbToHex,
  syncHslFromColor,
  syncHsvFromColor,
} from "@/lib/color";
import type { Hsl, Hsv } from "@/lib/color";
import { cssVars } from "@/lib/css-vars";
import { reportUnexpectedError } from "@/lib/error-tracking";
import { cn } from "@/lib/utils";
import { HEX_COLOR, hexToRgb } from "@/shared/color";
import { pickScreenColor } from "@/components/ui/eye-dropper";
import { COLOR_PICKER_FALLBACK } from "@/shared/design-colors";

type EyeDropperInstance = {
  open: () => Promise<{ sRGBHex: string }>;
};

type EyeDropperConstructor = new () => EyeDropperInstance;

declare global {
  interface Window {
    EyeDropper?: EyeDropperConstructor;
  }
}

type ColorFormat = "hex" | "rgb" | "hsl";

const COLOR_FORMAT_OPTIONS: ReadonlyArray<{ label: string; value: ColorFormat }> = [
  { label: "HEX", value: "hex" },
  { label: "RGB", value: "rgb" },
  { label: "HSL", value: "hsl" },
];

const SIGNED_INTEGER = /^-?\d+$/;

function isColorFormat(value: string | null): value is ColorFormat {
  return value === "hex" || value === "rgb" || value === "hsl";
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function subscribeNoop(): () => void {
  return () => {};
}

function getEyeDropperSupported(): boolean {
  return typeof window !== "undefined" && Boolean(window.EyeDropper);
}

function getEyeDropperServerSnapshot(): boolean {
  return false;
}

/** Returns `value` when it matches a valid hex colour, or `fallback` otherwise. */
export function colorPickerSwatchValue(value: string, fallback: string): string {
  return HEX_COLOR.test(value) ? value : fallback;
}

/** Props for `ColorPicker`, controlling the hex colour value, callbacks, fallback swatch colour, and accessibility labels. */
export type ColorPickerProps = {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  disabled?: boolean;
  fallbackColor?: string;
  swatchAriaLabel?: string;
  hexAriaLabel?: string;
  hexInputClassName?: string;
  className?: string;
};

function ColorPickerArea({
  hsv,
  resolvedColor,
  disabled,
  onChange,
}: {
  hsv: Hsv;
  resolvedColor: string;
  disabled?: boolean;
  onChange: (next: Hsv) => void;
}) {
  const areaRef = useRef<HTMLDivElement>(null);
  const activePointerIdRef = useRef<number | null>(null);

  function updateFromClientPoint(clientX: number, clientY: number) {
    const area = areaRef.current;

    if (!area) return;

    const rect = area.getBoundingClientRect();

    if (rect.width === 0 || rect.height === 0) return;

    const s = clamp((clientX - rect.left) / rect.width, 0, 1) * 100;
    const v = clamp(1 - (clientY - rect.top) / rect.height, 0, 1) * 100;
    onChange({ h: hsv.h, s, v });
  }

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (disabled) return;

    if (event.pointerType === "mouse" && event.button !== 0) return;

    if (activePointerIdRef.current !== null) return;

    activePointerIdRef.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.focus();
    updateFromClientPoint(event.clientX, event.clientY);
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (activePointerIdRef.current !== event.pointerId) return;

    updateFromClientPoint(event.clientX, event.clientY);
  }

  function handlePointerEnd(event: React.PointerEvent<HTMLDivElement>) {
    if (activePointerIdRef.current !== event.pointerId) return;

    activePointerIdRef.current = null;
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (disabled) return;

    const step = event.shiftKey ? 10 : 1;

    switch (event.key) {
      case "ArrowLeft":
        event.preventDefault();
        onChange({ ...hsv, s: clamp(hsv.s - step, 0, 100) });
        break;
      case "ArrowRight":
        event.preventDefault();
        onChange({ ...hsv, s: clamp(hsv.s + step, 0, 100) });
        break;
      case "ArrowUp":
        event.preventDefault();
        onChange({ ...hsv, v: clamp(hsv.v + step, 0, 100) });
        break;
      case "ArrowDown":
        event.preventDefault();
        onChange({ ...hsv, v: clamp(hsv.v - step, 0, 100) });
        break;
      case "Home":
        event.preventDefault();
        onChange({ ...hsv, s: 0 });
        break;
      case "End":
        event.preventDefault();
        onChange({ ...hsv, s: 100 });
        break;
      default:
        break;
    }
  }

  return (
    <div
      ref={areaRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label="Saturation and brightness"
      aria-roledescription="2D colour picker"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(hsv.s)}
      aria-valuetext={`${Math.round(hsv.s)}% saturation, ${Math.round(hsv.v)}% brightness`}
      data-slot="color-picker-area"
      className={cn(
        "relative h-40 w-full cursor-crosshair touch-none select-none rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-popover",
        disabled && "pointer-events-none opacity-64",
      )}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onKeyDown={handleKeyDown}
    >
      <div
        aria-hidden="true"
        className="color-picker-area pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-black/10 dark:ring-white/15"
        style={cssVars({ "--color-picker-hue": `${hsv.h}deg` })}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-sm ring-1 ring-black/25"
        style={{
          backgroundColor: resolvedColor,
          left: `${hsv.s}%`,
          top: `${100 - hsv.v}%`,
        }}
      />
    </div>
  );
}

function ColorPickerHueSlider({
  hue,
  disabled,
  onChange,
}: {
  hue: number;
  disabled?: boolean;
  onChange: (nextHue: number) => void;
}) {
  return (
    <SliderPrimitive.Root
      className="flex flex-1 touch-none select-none items-center"
      disabled={disabled}
      max={360}
      min={0}
      onValueChange={(nextHue) => onChange(nextHue)}
      step={1}
      value={Math.round(hue)}
    >
      <SliderPrimitive.Control className="flex w-full cursor-pointer items-center py-1.5 data-disabled:pointer-events-none data-disabled:opacity-64">
        <SliderPrimitive.Track className="color-picker-hue-track relative h-3 w-full rounded-full ring-1 ring-inset ring-black/10 dark:ring-white/15">
          <SliderPrimitive.Thumb
            aria-label="Hue"
            className="color-picker-hue-thumb block size-4 rounded-full border-2 border-white shadow-sm ring-1 ring-black/25 outline-none transition-[box-shadow,scale] duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background motion-safe:data-dragging:scale-110 motion-reduce:transition-[box-shadow]"
            style={cssVars({ "--color-picker-hue": `${hue}deg` })}
          />
        </SliderPrimitive.Track>
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  );
}

function ChannelInput({
  label,
  shortLabel,
  value,
  min,
  max,
  disabled,
  onCommit,
}: {
  label: string;
  shortLabel: string;
  value: number;
  min: number;
  max: number;
  disabled?: boolean;
  onCommit: (next: number) => void;
}) {
  const [focused, setFocused] = useState(false);
  const dirty = useRef(false);
  const [draft, setDraft] = useState(String(value));

  function handleChange(event: React.ChangeEvent<HTMLInputElement>) {
    setDraft(event.target.value);
    dirty.current = true;
  }

  function handleBlur() {
    if (dirty.current) {
      const trimmed = draft.trim();

      if (SIGNED_INTEGER.test(trimmed)) {
        const clamped = clamp(Number.parseInt(trimmed, 10), min, max);

        if (clamped !== value) {
          onCommit(clamped);
        }
      }
    }

    dirty.current = false;
    setFocused(false);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.currentTarget.blur();

      return;
    }

    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;

    event.preventDefault();
    const delta = (event.shiftKey ? 10 : 1) * (event.key === "ArrowUp" ? 1 : -1);
    const next = clamp(value + delta, min, max);
    setDraft(String(next));
    dirty.current = false;

    if (next !== value) {
      onCommit(next);
    }
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <Input
        aria-label={label}
        autoComplete="off"
        className="text-center font-mono text-xs tabular-nums [&_input]:px-1.5 [&_input]:text-center"
        disabled={disabled}
        inputMode="numeric"
        onBlur={handleBlur}
        onChange={handleChange}
        onFocus={(event) => {
          setDraft(String(value));
          dirty.current = false;
          setFocused(true);
          event.currentTarget.select();
        }}
        onKeyDown={handleKeyDown}
        size="sm"
        spellCheck={false}
        value={focused ? draft : String(value)}
      />
      <span
        aria-hidden="true"
        className="text-center text-[10px] font-medium uppercase tracking-wider text-muted-foreground"
      >
        {shortLabel}
      </span>
    </div>
  );
}

function ColorFormatInputs({
  format,
  draft,
  resolvedColor,
  hsl,
  disabled,
  hexAriaLabel,
  onHexChange,
  onHexBlur,
  onHexKeyDown,
  onCommitRgb,
  onCommitHsl,
}: {
  format: ColorFormat;
  draft: string;
  resolvedColor: string;
  hsl: Hsl;
  disabled?: boolean;
  hexAriaLabel: string;
  onHexChange: (next: string) => void;
  onHexBlur: () => void;
  onHexKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  onCommitRgb: (nextHex: string) => void;
  onCommitHsl: (nextHsl: Hsl) => void;
}) {
  if (format === "hex") {
    return (
      <Input
        aria-label={hexAriaLabel}
        autoComplete="off"
        className="flex-1 font-mono text-xs"
        disabled={disabled}
        onBlur={onHexBlur}
        onChange={(event) => onHexChange(event.target.value)}
        onKeyDown={onHexKeyDown}
        size="sm"
        spellCheck={false}
        value={draft}
      />
    );
  }

  if (format === "rgb") {
    const rgb = hexToRgb(resolvedColor);

    return (
      <div className="flex flex-1 gap-1.5">
        <ChannelInput
          disabled={disabled}
          label="Red"
          max={255}
          min={0}
          onCommit={(r) => onCommitRgb(rgbToHex({ ...rgb, r }))}
          shortLabel="R"
          value={rgb.r}
        />
        <ChannelInput
          disabled={disabled}
          label="Green"
          max={255}
          min={0}
          onCommit={(g) => onCommitRgb(rgbToHex({ ...rgb, g }))}
          shortLabel="G"
          value={rgb.g}
        />
        <ChannelInput
          disabled={disabled}
          label="Blue"
          max={255}
          min={0}
          onCommit={(b) => onCommitRgb(rgbToHex({ ...rgb, b }))}
          shortLabel="B"
          value={rgb.b}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-1 gap-1.5">
      <ChannelInput
        disabled={disabled}
        label="Hue"
        max={360}
        min={0}
        onCommit={(h) => onCommitHsl({ ...hsl, h })}
        shortLabel="H"
        value={Math.round(hsl.h)}
      />
      <ChannelInput
        disabled={disabled}
        label="Saturation"
        max={100}
        min={0}
        onCommit={(s) => onCommitHsl({ ...hsl, s })}
        shortLabel="S"
        value={Math.round(hsl.s)}
      />
      <ChannelInput
        disabled={disabled}
        label="Lightness"
        max={100}
        min={0}
        onCommit={(l) => onCommitHsl({ ...hsl, l })}
        shortLabel="L"
        value={Math.round(hsl.l)}
      />
    </div>
  );
}

/** Hex colour input paired with a swatch popover containing a 2D saturation/brightness area, hue slider, optional screen eyedropper, and HEX/RGB/HSL inputs. */
export function ColorPicker({
  id,
  value,
  onChange,
  onBlur,
  disabled,
  fallbackColor = COLOR_PICKER_FALLBACK,
  swatchAriaLabel = "Colour",
  hexAriaLabel = "Colour hex code",
  hexInputClassName,
  className,
}: ColorPickerProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const resolvedColor = colorPickerSwatchValue(value, fallbackColor);
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<ColorFormat>("hex");
  const [draft, setDraft] = useState(value);
  const [syncedValue, setSyncedValue] = useState(value);
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(resolvedColor));
  const [hsl, setHsl] = useState<Hsl>(() => hexToHsl(resolvedColor));

  const supportsEyeDropper = useSyncExternalStore(
    subscribeNoop,
    getEyeDropperSupported,
    getEyeDropperServerSnapshot,
  );

  if (value !== syncedValue) {
    setSyncedValue(value);
    setDraft(value);

    if (HEX_COLOR.test(value)) {
      setHsv(syncHsvFromColor(value, hsv));
      setHsl(syncHslFromColor(value, hsl));
    }
  }

  function commitHex(nextHex: string) {
    const normalized = nextHex.toLowerCase();
    setSyncedValue(normalized);
    setDraft(normalized);
    setHsv(syncHsvFromColor(normalized, hsv));
    setHsl(syncHslFromColor(normalized, hsl));

    if (normalized !== value.toLowerCase()) {
      onChange(normalized);
    }
  }

  function commitHsv(nextHsv: Hsv) {
    setHsv(nextHsv);
    const nextHex = hsvToHex(nextHsv);
    setHsl(syncHslFromColor(nextHex, { ...hsl, h: nextHsv.h }));

    if (nextHex === value.toLowerCase()) return;

    setSyncedValue(nextHex);
    setDraft(nextHex);
    onChange(nextHex);
  }

  function commitHsl(nextHsl: Hsl) {
    setHsl(nextHsl);
    const nextHex = hslToHex(nextHsl);
    setHsv(syncHsvFromColor(nextHex, { ...hsv, h: nextHsl.h }));

    if (nextHex === value.toLowerCase()) return;

    setSyncedValue(nextHex);
    setDraft(nextHex);
    onChange(nextHex);
  }

  function handleHexChange(next: string) {
    setDraft(next);

    if (HEX_COLOR.test(next)) {
      const normalized = next.toLowerCase();
      setSyncedValue(normalized);
      setHsv(syncHsvFromColor(normalized, hsv));
      setHsl(syncHslFromColor(normalized, hsl));
      onChange(normalized);
    }
  }

  function handleHexBlur() {
    const parsed = parseHexColor(draft);

    if (parsed) {
      commitHex(parsed);
    } else {
      setDraft(value);
    }

    onBlur?.();
  }

  function handleHexKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;

    const parsed = parseHexColor(draft);

    if (parsed) {
      commitHex(parsed);
    }
  }

  async function handleEyeDropper() {
    const EyeDropperCtor = window.EyeDropper;

    if (!EyeDropperCtor || disabled) return;

    const picked = await pickScreenColor(() => new EyeDropperCtor().open());

    if (Result.isFailure(picked)) {
      if (picked.failure.reason === "Failed") reportUnexpectedError(picked.failure);

      return;
    }

    const parsed = parseHexColor(picked.success);

    if (parsed) {
      commitHex(parsed);
    }
  }

  return (
    <Row gap={2} className={className}>
      <Popover
        open={disabled ? false : open}
        onOpenChange={(nextOpen) => {
          if (disabled) return;

          setOpen(nextOpen);

          if (!nextOpen) onBlur?.();
        }}
      >
        <PopoverTrigger
          id={fieldId}
          aria-label={swatchAriaLabel}
          disabled={disabled}
          data-slot="color-picker-trigger"
          className="relative inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-input bg-background p-1 shadow-xs/5 outline-none ring-ring/24 transition-[scale,box-shadow,border-color] duration-150 before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-lg)-1px)] not-disabled:not-focus-visible:before:shadow-[0_1px_--theme(--color-black/4%)] motion-safe:active:scale-[0.97] motion-reduce:transition-[box-shadow,border-color] focus-visible:border-ring focus-visible:ring-[3px] data-popup-open:border-ring data-popup-open:ring-[3px] disabled:cursor-not-allowed disabled:opacity-64 sm:size-8 dark:bg-input/32 dark:not-disabled:not-focus-visible:before:shadow-[0_-1px_--theme(--color-white/6%)]"
        >
          <span
            aria-hidden="true"
            className="block size-full rounded-[calc(var(--radius-lg)-5px)] ring-1 ring-inset ring-black/10 dark:ring-white/15"
            style={{ backgroundColor: resolvedColor }}
          />
        </PopoverTrigger>
        <PopoverPopup
          align="start"
          sideOffset={6}
          className="w-64 [&_[data-slot=popover-viewport]]:p-3"
        >
          <div className="flex flex-col gap-3" data-slot="color-picker-content">
            <ColorPickerArea
              disabled={disabled}
              hsv={hsv}
              onChange={commitHsv}
              resolvedColor={resolvedColor}
            />
            <div className="flex items-center gap-2">
              {supportsEyeDropper ? (
                <Button
                  aria-label="Pick colour from screen"
                  disabled={disabled}
                  onClick={handleEyeDropper}
                  size="icon-sm"
                  variant="outline"
                >
                  <PipetteIcon />
                </Button>
              ) : null}
              <ColorPickerHueSlider
                disabled={disabled}
                hue={hsv.h}
                onChange={(h) => commitHsv({ ...hsv, h })}
              />
            </div>
            <div className="flex items-start gap-1.5">
              <Select
                disabled={disabled}
                items={COLOR_FORMAT_OPTIONS}
                onValueChange={(nextFormat) => {
                  if (isColorFormat(nextFormat)) setFormat(nextFormat);
                }}
                value={format}
              >
                <SelectTrigger
                  aria-label="Colour format"
                  className="w-18 min-w-0! shrink-0 text-xs"
                  size="sm"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectPopup align="start">
                  {COLOR_FORMAT_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
              <ColorFormatInputs
                disabled={disabled}
                draft={draft}
                format={format}
                hexAriaLabel={hexAriaLabel}
                hsl={hsl}
                onCommitHsl={commitHsl}
                onCommitRgb={commitHex}
                onHexBlur={handleHexBlur}
                onHexChange={handleHexChange}
                onHexKeyDown={handleHexKeyDown}
                resolvedColor={resolvedColor}
              />
            </div>
          </div>
        </PopoverPopup>
      </Popover>
      <Input
        aria-label={hexAriaLabel}
        autoComplete="off"
        className={cn("w-32 font-mono", hexInputClassName)}
        disabled={disabled}
        onBlur={handleHexBlur}
        onChange={(event) => handleHexChange(event.target.value)}
        onKeyDown={handleHexKeyDown}
        spellCheck={false}
        value={draft}
      />
    </Row>
  );
}
