import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useStore } from "@tanstack/react-form";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AlignBoxBottomCenterIcon,
  AlignBoxMiddleCenterIcon,
  AlignBoxTopCenterIcon,
  ArrowDown01Icon,
  ArrowUp01Icon,
  Delete02Icon,
  OrientationImageLandscapeToPotraitIcon,
  OrientationImagePotraitToLandscapeIcon,
  PlusSignIcon,
  TextBoldIcon,
} from "@hugeicons/core-free-icons";
import type { Id } from "@/convex/_generated/dataModel";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { cn } from "@/lib/utils";
import { withForm } from "@/components/forms/form";
import { SponsorLogos } from "./sponsor-logos";
import {
  DEFAULT_LINE_TEXT_COLOR,
  LINE_FONT_SIZE_MAX_MM,
  LINE_FONT_SIZE_MIN_MM,
  LINE_FONT_SIZE_STEP_MM,
} from "./badge-layout";
import { BADGE_FONT_FAMILIES } from "./badge-font-assets";
import {
  BADGE_MIN_MM,
  DEFAULT_BADGE_CONFIG,
  LOGO_SIZE_MIN_MM,
  ORG_LOGO_SIZE_MAX_MM,
  SPONSOR_LOGO_SIZE_MAX_MM,
  MIN_CONTENT_PADDING_MM,
  MAX_CONTENT_PADDING_MM,
  MIN_ACCENT_HEIGHT_MM,
  MAX_ACCENT_HEIGHT_MM,
  MIN_LINE_GAP_MM,
  MAX_LINE_GAP_MM,
  MIN_SPONSOR_LOGO_GAP_MM,
  MAX_SPONSOR_LOGO_GAP_MM,
  MIN_LOGO_TEXT_GAP_MM,
  MAX_LOGO_TEXT_GAP_MM,
  MIN_SHEET_MARGIN_MM,
  MAX_SHEET_MARGIN_MM,
  MIN_SHEET_BADGE_GAP_MM,
  MAX_SHEET_BADGE_GAP_MM,
  MIN_CUT_GUIDE_STROKE_WIDTH_MM,
  MAX_CUT_GUIDE_STROKE_WIDTH_MM,
  MIN_CUT_GUIDE_RADIUS_MM,
  MAX_CUT_GUIDE_RADIUS_MM,
  maxBadgeHeightMm,
  maxBadgeWidthMm,
} from "./types";
import type { BadgeConfig, BadgeLine, BadgeLineFontWeight, BadgeLinePosition } from "./types";

type Field = { _id: Id<"participantFields">; label: string; key: string };
type SponsorLogo = { storageId: Id<"_storage">; order: number; url: string };

const LINE_POSITIONS: {
  value: BadgeLinePosition;
  label: string;
  icon: typeof AlignBoxTopCenterIcon;
}[] = [
  { value: "top", label: "Top", icon: AlignBoxTopCenterIcon },
  { value: "middle", label: "Middle", icon: AlignBoxMiddleCenterIcon },
  { value: "bottom", label: "Bottom", icon: AlignBoxBottomCenterIcon },
];
const LINE_FONT_WEIGHTS: {
  value: BadgeLineFontWeight;
  label: string;
  strokeWidth: number;
  className?: string;
}[] = [
  { value: 400, label: "Regular", strokeWidth: 1.6, className: "opacity-60" },
  { value: 500, label: "Medium", strokeWidth: 1.9 },
  { value: 600, label: "Semibold", strokeWidth: 2.2 },
  { value: 700, label: "Bold", strokeWidth: 2.5 },
];

function selectedLinePosition(value: BadgeLinePosition) {
  return LINE_POSITIONS.find((position) => position.value === value) ?? LINE_POSITIONS[1];
}

function selectedLineFontWeight(value: BadgeLineFontWeight) {
  return LINE_FONT_WEIGHTS.find((weight) => weight.value === value) ?? LINE_FONT_WEIGHTS[0];
}

const variableChipClassName =
  "inline-flex items-center rounded-md bg-background px-1.5 py-0.5 font-mono text-xs text-foreground ring-1 ring-foreground/10";
const fullHexColorPattern = /^#[0-9a-fA-F]{6}$/;

function TemplateVariable({ name, onClick }: { name: string; onClick?: () => void }) {
  const label = `{{ ${name} }}`;
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={cn(variableChipClassName, "cursor-pointer transition-colors hover:bg-accent/50")}
      >
        {label}
      </button>
    );
  }
  return <span className={variableChipClassName}>{label}</span>;
}

function MmInput({
  id,
  value,
  min,
  max,
  step = 1,
  disabled,
  invalid,
  ariaLabel,
  onChange,
}: {
  id?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
  invalid?: boolean;
  ariaLabel?: string;
  onChange: (value: number) => void;
}) {
  return (
    <InputGroup>
      <InputGroupInput
        id={id}
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={invalid}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <InputGroupAddon align="inline-end">
        <InputGroupText>mm</InputGroupText>
      </InputGroupAddon>
    </InputGroup>
  );
}

function lineId() {
  return crypto.randomUUID();
}

function newLine(order: number): BadgeLine {
  return {
    id: lineId(),
    template: "{{ name }}",
    position: "middle",
    fontSizeMm: 4,
    fontWeight: 400,
    textColor: DEFAULT_LINE_TEXT_COLOR,
    order,
  };
}

function reorderLines(lines: BadgeLine[]) {
  return lines.map((line, order) => ({ ...line, order }));
}

export const PrintablesCustomizer = withForm({
  defaultValues: DEFAULT_BADGE_CONFIG,
  props: {
    eventId: "" as Id<"events">,
    fields: [] as Field[],
    sponsorLogos: [] as SponsorLogo[],
    templateSaved: false,
    orgAccentColor: "",
    orgSlug: "",
  },
  render: function PrintablesCustomizerForm({
    form,
    eventId,
    fields,
    sponsorLogos,
    templateSaved,
    orgAccentColor,
    orgSlug,
  }) {
    const config = useStore(form.store, (state) => state.values);
    const [accentDraft, setAccentDraft] = useState(config.accentColorOverride ?? orgAccentColor);
    const [cutGuideColorDraft, setCutGuideColorDraft] = useState(config.cutGuideColor);
    const fontOptions = useMemo(() => {
      const families = [...BADGE_FONT_FAMILIES] as string[];
      return config.fontFamily && !families.includes(config.fontFamily)
        ? [config.fontFamily, ...families]
        : families;
    }, [config.fontFamily]);

    const isLandscape = config.badgeWidthMm >= config.badgeHeightMm;
    const maxWidth = maxBadgeWidthMm(
      config.paperSize,
      config.sheetOrientation,
      config.sheetMarginMm,
    );
    const maxHeight = maxBadgeHeightMm(
      config.paperSize,
      config.sheetOrientation,
      config.sheetMarginMm,
    );
    const colorPickerValue = fullHexColorPattern.test(config.accentColorOverride ?? "")
      ? config.accentColorOverride!
      : fullHexColorPattern.test(orgAccentColor)
        ? orgAccentColor
        : "#18181b";
    const cutGuideColorPickerValue = fullHexColorPattern.test(config.cutGuideColor)
      ? config.cutGuideColor
      : DEFAULT_BADGE_CONFIG.cutGuideColor;
    const cutGuideRadiusMax = Math.min(
      MAX_CUT_GUIDE_RADIUS_MM,
      Number.isFinite(config.badgeWidthMm) ? config.badgeWidthMm / 2 : MAX_CUT_GUIDE_RADIUS_MM,
      Number.isFinite(config.badgeHeightMm) ? config.badgeHeightMm / 2 : MAX_CUT_GUIDE_RADIUS_MM,
    );
    const outOfRange = (mm: number, max: number) =>
      !Number.isFinite(mm) || mm < BADGE_MIN_MM || mm > max;
    const logoOutOfRange = (mm: number, max: number) =>
      !Number.isFinite(mm) || mm < LOGO_SIZE_MIN_MM || mm > max;
    const lineFontSizeOutOfRange = (mm: number) =>
      !Number.isFinite(mm) || mm < LINE_FONT_SIZE_MIN_MM || mm > LINE_FONT_SIZE_MAX_MM;
    const layoutValueOutOfRange = (mm: number, min: number, max: number) =>
      !Number.isFinite(mm) || mm < min || mm > max;

    useEffect(() => {
      setAccentDraft(config.accentColorOverride ?? orgAccentColor);
    }, [config.accentColorOverride, orgAccentColor]);

    useEffect(() => {
      setCutGuideColorDraft(config.cutGuideColor);
    }, [config.cutGuideColor]);

    function setLines(lines: BadgeLine[]) {
      form.setFieldValue("lines", reorderLines(lines));
    }

    function updateLine(targetLineId: string, patch: Partial<BadgeLine>) {
      setLines(
        config.lines.map((line) => (line.id === targetLineId ? { ...line, ...patch } : line)),
      );
    }

    function moveLine(index: number, direction: -1 | 1) {
      form.setFieldValue("lines", (lines) => {
        const nextIndex = index + direction;
        if (nextIndex < 0 || nextIndex >= lines.length) return reorderLines(lines);
        const next = [...lines];
        const [line] = next.splice(index, 1);
        next.splice(nextIndex, 0, line);
        return reorderLines(next);
      });
    }

    function appendVariable(line: BadgeLine, variable: string) {
      updateLine(line.id, {
        template: `${line.template}${line.template.endsWith(" ") || line.template === "" ? "" : " "}{{ ${variable} }}`,
      });
    }

    return (
      <form
        className="contents"
        onSubmit={(e) => {
          e.preventDefault();
          void form.handleSubmit();
        }}
      >
        <form.AppForm>
          <Stack gap={6}>
            <Card>
              <CardHeader>
                <CardTitle>Sheet</CardTitle>
              </CardHeader>
              <CardContent>
                <Stack gap={4}>
                  <Stack gap={2}>
                    <Label htmlFor="paper-size">Size</Label>
                    <NativeSelect
                      id="paper-size"
                      className="w-full"
                      value={config.paperSize}
                      onChange={(e) =>
                        form.setFieldValue("paperSize", e.target.value as BadgeConfig["paperSize"])
                      }
                    >
                      <NativeSelectOption value="a4">A4</NativeSelectOption>
                      <NativeSelectOption value="a3">A3</NativeSelectOption>
                    </NativeSelect>
                  </Stack>

                  <Stack gap={2}>
                    <Label htmlFor="sheet-orientation">Orientation</Label>
                    <NativeSelect
                      id="sheet-orientation"
                      className="w-full"
                      value={config.sheetOrientation}
                      onChange={(e) =>
                        form.setFieldValue(
                          "sheetOrientation",
                          e.target.value as BadgeConfig["sheetOrientation"],
                        )
                      }
                    >
                      <NativeSelectOption value="portrait">Portrait</NativeSelectOption>
                      <NativeSelectOption value="landscape">Landscape</NativeSelectOption>
                    </NativeSelect>
                  </Stack>

                  <Stack gap={2}>
                    <Label htmlFor="sheet-margin">Margin</Label>
                    <MmInput
                      id="sheet-margin"
                      min={MIN_SHEET_MARGIN_MM}
                      max={MAX_SHEET_MARGIN_MM}
                      step={0.5}
                      value={config.sheetMarginMm}
                      invalid={layoutValueOutOfRange(
                        config.sheetMarginMm,
                        MIN_SHEET_MARGIN_MM,
                        MAX_SHEET_MARGIN_MM,
                      )}
                      onChange={(value) => form.setFieldValue("sheetMarginMm", value)}
                    />
                  </Stack>

                  <Row gap={2}>
                    <Stack gap={1} className="flex-1">
                      <Label htmlFor="sheet-badge-gap-x" className="text-xs text-muted-foreground">
                        Horizontal gap
                      </Label>
                      <MmInput
                        id="sheet-badge-gap-x"
                        min={MIN_SHEET_BADGE_GAP_MM}
                        max={MAX_SHEET_BADGE_GAP_MM}
                        step={0.5}
                        value={config.sheetBadgeGapXMm}
                        invalid={layoutValueOutOfRange(
                          config.sheetBadgeGapXMm,
                          MIN_SHEET_BADGE_GAP_MM,
                          MAX_SHEET_BADGE_GAP_MM,
                        )}
                        onChange={(value) => form.setFieldValue("sheetBadgeGapXMm", value)}
                      />
                    </Stack>
                    <Stack gap={1} className="flex-1">
                      <Label htmlFor="sheet-badge-gap-y" className="text-xs text-muted-foreground">
                        Vertical gap
                      </Label>
                      <MmInput
                        id="sheet-badge-gap-y"
                        min={MIN_SHEET_BADGE_GAP_MM}
                        max={MAX_SHEET_BADGE_GAP_MM}
                        step={0.5}
                        value={config.sheetBadgeGapYMm}
                        invalid={layoutValueOutOfRange(
                          config.sheetBadgeGapYMm,
                          MIN_SHEET_BADGE_GAP_MM,
                          MAX_SHEET_BADGE_GAP_MM,
                        )}
                        onChange={(value) => form.setFieldValue("sheetBadgeGapYMm", value)}
                      />
                    </Stack>
                  </Row>
                  {(layoutValueOutOfRange(
                    config.sheetMarginMm,
                    MIN_SHEET_MARGIN_MM,
                    MAX_SHEET_MARGIN_MM,
                  ) ||
                    layoutValueOutOfRange(
                      config.sheetBadgeGapXMm,
                      MIN_SHEET_BADGE_GAP_MM,
                      MAX_SHEET_BADGE_GAP_MM,
                    ) ||
                    layoutValueOutOfRange(
                      config.sheetBadgeGapYMm,
                      MIN_SHEET_BADGE_GAP_MM,
                      MAX_SHEET_BADGE_GAP_MM,
                    )) && (
                    <Text variant="muted" className="text-xs text-destructive">
                      Sheet spacing values are outside their allowed ranges.
                    </Text>
                  )}
                </Stack>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Badge</CardTitle>
              </CardHeader>
              <CardContent>
                <Stack gap={4}>
                  <Stack gap={2}>
                    <Row gap={2} className="items-end">
                      <Stack gap={1} className="flex-1">
                        <Label htmlFor="badge-width">Width</Label>
                        <MmInput
                          id="badge-width"
                          min={BADGE_MIN_MM}
                          max={maxWidth}
                          value={config.badgeWidthMm}
                          invalid={outOfRange(config.badgeWidthMm, maxWidth)}
                          onChange={(value) => form.setFieldValue("badgeWidthMm", value)}
                        />
                      </Stack>
                      <Stack gap={1} className="flex-1">
                        <Label htmlFor="badge-height">Height</Label>
                        <MmInput
                          id="badge-height"
                          min={BADGE_MIN_MM}
                          max={maxHeight}
                          value={config.badgeHeightMm}
                          invalid={outOfRange(config.badgeHeightMm, maxHeight)}
                          onChange={(value) => form.setFieldValue("badgeHeightMm", value)}
                        />
                      </Stack>
                      <Button
                        variant="outline"
                        size="icon"
                        type="button"
                        aria-label={isLandscape ? "Switch to portrait" : "Switch to landscape"}
                        onClick={() => {
                          form.setFieldValue("badgeWidthMm", config.badgeHeightMm);
                          form.setFieldValue("badgeHeightMm", config.badgeWidthMm);
                        }}
                      >
                        <HugeiconsIcon
                          icon={
                            isLandscape
                              ? OrientationImagePotraitToLandscapeIcon
                              : OrientationImageLandscapeToPotraitIcon
                          }
                          size={18}
                        />
                      </Button>
                    </Row>
                    {(outOfRange(config.badgeWidthMm, maxWidth) ||
                      outOfRange(config.badgeHeightMm, maxHeight)) && (
                      <Text variant="muted" className="text-xs text-destructive">
                        Width must be {BADGE_MIN_MM}–{maxWidth} mm and height {BADGE_MIN_MM}–
                        {maxHeight} mm for {config.paperSize.toUpperCase()}.
                      </Text>
                    )}
                  </Stack>

                  <Stack gap={2}>
                    <Label htmlFor="badge-padding">Padding</Label>
                    <MmInput
                      id="badge-padding"
                      min={MIN_CONTENT_PADDING_MM}
                      max={MAX_CONTENT_PADDING_MM}
                      step={0.5}
                      value={config.contentPaddingMm}
                      invalid={layoutValueOutOfRange(
                        config.contentPaddingMm,
                        MIN_CONTENT_PADDING_MM,
                        MAX_CONTENT_PADDING_MM,
                      )}
                      onChange={(value) => form.setFieldValue("contentPaddingMm", value)}
                    />
                  </Stack>
                  {layoutValueOutOfRange(
                    config.contentPaddingMm,
                    MIN_CONTENT_PADDING_MM,
                    MAX_CONTENT_PADDING_MM,
                  ) ? (
                    <Text variant="muted" className="text-xs text-destructive">
                      Padding is outside its allowed range.
                    </Text>
                  ) : null}
                </Stack>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Typography</CardTitle>
              </CardHeader>
              <CardContent>
                <Stack gap={4}>
                  <Stack gap={2}>
                    <Label htmlFor="badge-font">Font</Label>
                    <NativeSelect
                      id="badge-font"
                      className="w-full"
                      value={config.fontFamily}
                      onChange={(e) => form.setFieldValue("fontFamily", e.target.value)}
                    >
                      {fontOptions.map((font) => (
                        <NativeSelectOption key={font} value={font}>
                          {font}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </Stack>
                </Stack>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Accent colour</CardTitle>
                <CardAction>
                  <form.AppField name="accentEnabled">
                    {(field) => (
                      <Switch
                        id="accent-enabled"
                        aria-label="Accent colour"
                        checked={Boolean(field.state.value)}
                        onBlur={field.handleBlur}
                        onCheckedChange={(checked) => field.handleChange(Boolean(checked))}
                      />
                    )}
                  </form.AppField>
                </CardAction>
              </CardHeader>
              {config.accentEnabled ? (
                <CardContent>
                  <Stack gap={4}>
                    <Stack gap={2}>
                      <Label htmlFor="accent-colour-source">Accent colour</Label>
                      <NativeSelect
                        id="accent-colour-source"
                        className="w-full"
                        value={config.accentColorSource}
                        onChange={(e) =>
                          form.setFieldValue(
                            "accentColorSource",
                            e.target.value as BadgeConfig["accentColorSource"],
                          )
                        }
                      >
                        <NativeSelectOption value="organization">
                          Organisation colour
                        </NativeSelectOption>
                        <NativeSelectOption value="custom">Custom colour</NativeSelectOption>
                      </NativeSelect>
                    </Stack>
                    {config.accentColorSource === "custom" ? (
                      <Stack gap={2}>
                        <Label htmlFor="accent-colour">Colour</Label>
                        <Row gap={2}>
                          <input
                            id="accent-colour"
                            type="color"
                            aria-label="Custom accent colour"
                            value={colorPickerValue}
                            onChange={(e) => {
                              setAccentDraft(e.target.value);
                              form.setFieldValue("accentColorOverride", e.target.value);
                            }}
                            className="size-8 cursor-pointer overflow-hidden rounded-md border bg-transparent p-0 [&::-moz-color-swatch]:border-none [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-none"
                          />
                          <Input
                            value={accentDraft}
                            onChange={(e) => {
                              const next = e.target.value;
                              setAccentDraft(next);
                              if (fullHexColorPattern.test(next)) {
                                form.setFieldValue("accentColorOverride", next);
                              }
                            }}
                            aria-label="Custom accent colour hex code"
                            className="w-32"
                          />
                        </Row>
                      </Stack>
                    ) : null}

                    <Stack gap={2}>
                      <Label htmlFor="accent-height">Accent height</Label>
                      <MmInput
                        id="accent-height"
                        min={MIN_ACCENT_HEIGHT_MM}
                        max={MAX_ACCENT_HEIGHT_MM}
                        step={0.5}
                        value={config.accentHeightMm}
                        invalid={layoutValueOutOfRange(
                          config.accentHeightMm,
                          MIN_ACCENT_HEIGHT_MM,
                          MAX_ACCENT_HEIGHT_MM,
                        )}
                        onChange={(value) => form.setFieldValue("accentHeightMm", value)}
                      />
                    </Stack>
                    {layoutValueOutOfRange(
                      config.accentHeightMm,
                      MIN_ACCENT_HEIGHT_MM,
                      MAX_ACCENT_HEIGHT_MM,
                    ) ? (
                      <Text variant="muted" className="text-xs text-destructive">
                        Accent height is outside its allowed range.
                      </Text>
                    ) : null}
                  </Stack>
                </CardContent>
              ) : null}
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Cut guides</CardTitle>
                <CardAction>
                  <form.AppField name="cutGuides">
                    {(field) => (
                      <Switch
                        id="cut-guides"
                        aria-label="Cut guides"
                        checked={Boolean(field.state.value)}
                        onBlur={field.handleBlur}
                        onCheckedChange={(checked) => field.handleChange(Boolean(checked))}
                      />
                    )}
                  </form.AppField>
                </CardAction>
              </CardHeader>
              {config.cutGuides ? (
                <CardContent>
                  <Stack gap={3}>
                    <Stack gap={2}>
                      <Label htmlFor="cut-guide-colour">Colour</Label>
                      <Row gap={2}>
                        <input
                          id="cut-guide-colour"
                          type="color"
                          aria-label="Cut guide colour"
                          value={cutGuideColorPickerValue}
                          onChange={(e) => {
                            setCutGuideColorDraft(e.target.value);
                            form.setFieldValue("cutGuideColor", e.target.value);
                          }}
                          className="size-8 cursor-pointer overflow-hidden rounded-md border bg-transparent p-0 [&::-moz-color-swatch]:border-none [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-none"
                        />
                        <Input
                          value={cutGuideColorDraft}
                          onChange={(e) => {
                            const next = e.target.value;
                            setCutGuideColorDraft(next);
                            if (fullHexColorPattern.test(next)) {
                              form.setFieldValue("cutGuideColor", next);
                            }
                          }}
                          aria-label="Cut guide colour hex code"
                          className="w-32"
                        />
                      </Row>
                    </Stack>
                    <Row gap={2}>
                      <Stack gap={1} className="flex-1">
                        <Label
                          htmlFor="cut-guide-stroke-width"
                          className="text-xs text-muted-foreground"
                        >
                          Line thickness
                        </Label>
                        <MmInput
                          id="cut-guide-stroke-width"
                          min={MIN_CUT_GUIDE_STROKE_WIDTH_MM}
                          max={MAX_CUT_GUIDE_STROKE_WIDTH_MM}
                          step={0.1}
                          value={config.cutGuideStrokeWidthMm}
                          invalid={layoutValueOutOfRange(
                            config.cutGuideStrokeWidthMm,
                            MIN_CUT_GUIDE_STROKE_WIDTH_MM,
                            MAX_CUT_GUIDE_STROKE_WIDTH_MM,
                          )}
                          onChange={(value) => form.setFieldValue("cutGuideStrokeWidthMm", value)}
                        />
                      </Stack>
                      <Stack gap={1} className="flex-1">
                        <Label htmlFor="cut-guide-radius" className="text-xs text-muted-foreground">
                          Corner radius
                        </Label>
                        <MmInput
                          id="cut-guide-radius"
                          min={MIN_CUT_GUIDE_RADIUS_MM}
                          max={cutGuideRadiusMax}
                          step={0.5}
                          value={config.cutGuideRadiusMm}
                          invalid={layoutValueOutOfRange(
                            config.cutGuideRadiusMm,
                            MIN_CUT_GUIDE_RADIUS_MM,
                            cutGuideRadiusMax,
                          )}
                          onChange={(value) => form.setFieldValue("cutGuideRadiusMm", value)}
                        />
                      </Stack>
                    </Row>
                    {(layoutValueOutOfRange(
                      config.cutGuideStrokeWidthMm,
                      MIN_CUT_GUIDE_STROKE_WIDTH_MM,
                      MAX_CUT_GUIDE_STROKE_WIDTH_MM,
                    ) ||
                      layoutValueOutOfRange(
                        config.cutGuideRadiusMm,
                        MIN_CUT_GUIDE_RADIUS_MM,
                        cutGuideRadiusMax,
                      )) && (
                      <Text variant="muted" className="text-xs text-destructive">
                        Cut guide values are outside their allowed ranges.
                      </Text>
                    )}
                  </Stack>
                </CardContent>
              ) : null}
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Organisation logo</CardTitle>
                <CardAction>
                  <form.AppField name="showLogo">
                    {(field) => (
                      <Switch
                        id="show-logo"
                        aria-label="Organisation logo"
                        checked={Boolean(field.state.value)}
                        onBlur={field.handleBlur}
                        onCheckedChange={(checked) => field.handleChange(Boolean(checked))}
                      />
                    )}
                  </form.AppField>
                </CardAction>
              </CardHeader>
              {config.showLogo ? (
                <CardContent>
                  <Stack gap={4}>
                    <Link
                      to="/dashboard/$org/settings"
                      params={{ org: orgSlug }}
                      className={buttonVariants({ variant: "outline" })}
                    >
                      Change organisation logo
                    </Link>
                    <Stack gap={2}>
                      <Label htmlFor="org-logo-height">Height</Label>
                      <MmInput
                        id="org-logo-height"
                        min={LOGO_SIZE_MIN_MM}
                        max={ORG_LOGO_SIZE_MAX_MM}
                        value={config.orgLogoHeightMm}
                        invalid={logoOutOfRange(config.orgLogoHeightMm, ORG_LOGO_SIZE_MAX_MM)}
                        onChange={(value) => form.setFieldValue("orgLogoHeightMm", value)}
                      />
                    </Stack>
                    <Stack gap={2}>
                      <Label htmlFor="org-logo-text-gap">Text gap</Label>
                      <MmInput
                        id="org-logo-text-gap"
                        min={MIN_LOGO_TEXT_GAP_MM}
                        max={MAX_LOGO_TEXT_GAP_MM}
                        step={0.1}
                        value={config.orgLogoTextGapMm}
                        invalid={layoutValueOutOfRange(
                          config.orgLogoTextGapMm,
                          MIN_LOGO_TEXT_GAP_MM,
                          MAX_LOGO_TEXT_GAP_MM,
                        )}
                        onChange={(value) => form.setFieldValue("orgLogoTextGapMm", value)}
                      />
                    </Stack>
                    {logoOutOfRange(config.orgLogoHeightMm, ORG_LOGO_SIZE_MAX_MM) ? (
                      <Text variant="muted" className="text-xs text-destructive">
                        Organisation logo must be {LOGO_SIZE_MIN_MM}–{ORG_LOGO_SIZE_MAX_MM} mm.
                      </Text>
                    ) : null}
                    {layoutValueOutOfRange(
                      config.orgLogoTextGapMm,
                      MIN_LOGO_TEXT_GAP_MM,
                      MAX_LOGO_TEXT_GAP_MM,
                    ) ? (
                      <Text variant="muted" className="text-xs text-destructive">
                        Organisation logo text gap is outside its allowed range.
                      </Text>
                    ) : null}
                  </Stack>
                </CardContent>
              ) : null}
            </Card>

            <Card>
              <CardHeader>
                <CardTitle id="sponsor-logos-heading">Sponsor logos</CardTitle>
                <CardAction>
                  <form.AppField name="showSponsorLogos">
                    {(field) => (
                      <Switch
                        id="show-sponsor-logos"
                        aria-label="Sponsor logos"
                        checked={Boolean(field.state.value)}
                        onBlur={field.handleBlur}
                        onCheckedChange={(checked) => field.handleChange(Boolean(checked))}
                      />
                    )}
                  </form.AppField>
                </CardAction>
              </CardHeader>
              {config.showSponsorLogos ? (
                <CardContent>
                  <Stack gap={4}>
                    <Stack gap={2}>
                      <Row gap={2}>
                        <Stack gap={1} className="flex-1">
                          <Label
                            htmlFor="sponsor-logo-height"
                            className="text-xs text-muted-foreground"
                          >
                            Height
                          </Label>
                          <MmInput
                            id="sponsor-logo-height"
                            min={LOGO_SIZE_MIN_MM}
                            max={SPONSOR_LOGO_SIZE_MAX_MM}
                            value={config.sponsorLogoHeightMm}
                            invalid={logoOutOfRange(
                              config.sponsorLogoHeightMm,
                              SPONSOR_LOGO_SIZE_MAX_MM,
                            )}
                            onChange={(value) => form.setFieldValue("sponsorLogoHeightMm", value)}
                          />
                        </Stack>
                        <Stack gap={1} className="flex-1">
                          <Label htmlFor="sponsor-gap" className="text-xs text-muted-foreground">
                            Gap
                          </Label>
                          <MmInput
                            id="sponsor-gap"
                            min={MIN_SPONSOR_LOGO_GAP_MM}
                            max={MAX_SPONSOR_LOGO_GAP_MM}
                            step={0.1}
                            value={config.sponsorLogoGapMm}
                            invalid={layoutValueOutOfRange(
                              config.sponsorLogoGapMm,
                              MIN_SPONSOR_LOGO_GAP_MM,
                              MAX_SPONSOR_LOGO_GAP_MM,
                            )}
                            onChange={(value) => form.setFieldValue("sponsorLogoGapMm", value)}
                          />
                        </Stack>
                      </Row>
                      <Stack gap={1}>
                        <Label
                          htmlFor="sponsor-logo-text-gap"
                          className="text-xs text-muted-foreground"
                        >
                          Text gap
                        </Label>
                        <MmInput
                          id="sponsor-logo-text-gap"
                          min={MIN_LOGO_TEXT_GAP_MM}
                          max={MAX_LOGO_TEXT_GAP_MM}
                          step={0.1}
                          value={config.sponsorLogoTextGapMm}
                          invalid={layoutValueOutOfRange(
                            config.sponsorLogoTextGapMm,
                            MIN_LOGO_TEXT_GAP_MM,
                            MAX_LOGO_TEXT_GAP_MM,
                          )}
                          onChange={(value) => form.setFieldValue("sponsorLogoTextGapMm", value)}
                        />
                      </Stack>
                      {(logoOutOfRange(config.sponsorLogoHeightMm, SPONSOR_LOGO_SIZE_MAX_MM) ||
                        layoutValueOutOfRange(
                          config.sponsorLogoGapMm,
                          MIN_SPONSOR_LOGO_GAP_MM,
                          MAX_SPONSOR_LOGO_GAP_MM,
                        ) ||
                        layoutValueOutOfRange(
                          config.sponsorLogoTextGapMm,
                          MIN_LOGO_TEXT_GAP_MM,
                          MAX_LOGO_TEXT_GAP_MM,
                        )) && (
                        <Text variant="muted" className="text-xs text-destructive">
                          Sponsor logo values are outside their allowed ranges.
                        </Text>
                      )}
                    </Stack>
                    <SponsorLogos
                      eventId={eventId}
                      logos={sponsorLogos}
                      templateSaved={templateSaved}
                      labelledBy="sponsor-logos-heading"
                    />
                  </Stack>
                </CardContent>
              ) : null}
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Lines</CardTitle>
                <CardAction>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setLines([...config.lines, newLine(config.lines.length)])}
                  >
                    <HugeiconsIcon icon={PlusSignIcon} size={14} />
                    Add line
                  </Button>
                </CardAction>
              </CardHeader>
              <CardContent>
                <Stack gap={4}>
                  <Stack gap={2}>
                    <Label htmlFor="line-gap">Line gap</Label>
                    <MmInput
                      id="line-gap"
                      min={MIN_LINE_GAP_MM}
                      max={MAX_LINE_GAP_MM}
                      step={0.1}
                      value={config.lineGapMm}
                      invalid={layoutValueOutOfRange(
                        config.lineGapMm,
                        MIN_LINE_GAP_MM,
                        MAX_LINE_GAP_MM,
                      )}
                      onChange={(value) => form.setFieldValue("lineGapMm", value)}
                    />
                  </Stack>
                  {layoutValueOutOfRange(config.lineGapMm, MIN_LINE_GAP_MM, MAX_LINE_GAP_MM) ? (
                    <Text variant="muted" className="text-xs text-destructive">
                      Line gap is outside its allowed range.
                    </Text>
                  ) : null}

                  <Stack gap={2}>
                    {config.lines.map((line, index) => {
                      const activePosition = selectedLinePosition(line.position);
                      const activeWeight = selectedLineFontWeight(line.fontWeight);

                      return (
                        <Stack key={line.id} gap={2} className="rounded-lg border p-2">
                          <Row gap={2} className="items-center">
                            <Input
                              value={line.template}
                              onChange={(e) => updateLine(line.id, { template: e.target.value })}
                              aria-label="Line template"
                              className="flex-1"
                            />
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label="Move line up"
                              disabled={index === 0}
                              onClick={() => moveLine(index, -1)}
                            >
                              <HugeiconsIcon icon={ArrowUp01Icon} size={16} />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label="Move line down"
                              disabled={index === config.lines.length - 1}
                              onClick={() => moveLine(index, 1)}
                            >
                              <HugeiconsIcon icon={ArrowDown01Icon} size={16} />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label="Remove line"
                              onClick={() =>
                                setLines(config.lines.filter((current) => current.id !== line.id))
                              }
                            >
                              <HugeiconsIcon icon={Delete02Icon} size={16} />
                            </Button>
                          </Row>
                          <Row gap={2} className="flex-wrap">
                            <div className="w-24">
                              <MmInput
                                min={LINE_FONT_SIZE_MIN_MM}
                                max={LINE_FONT_SIZE_MAX_MM}
                                step={LINE_FONT_SIZE_STEP_MM}
                                value={line.fontSizeMm}
                                invalid={lineFontSizeOutOfRange(line.fontSizeMm)}
                                ariaLabel="Line font size"
                                onChange={(value) => updateLine(line.id, { fontSizeMm: value })}
                              />
                            </div>
                            <Select
                              value={String(line.fontWeight)}
                              onValueChange={(value) =>
                                updateLine(line.id, {
                                  fontWeight: Number(value) as BadgeLineFontWeight,
                                })
                              }
                            >
                              <SelectTrigger
                                aria-label="Line font weight"
                                size="sm"
                                className="w-36"
                              >
                                <span data-slot="select-value">
                                  <HugeiconsIcon
                                    icon={TextBoldIcon}
                                    size={16}
                                    strokeWidth={activeWeight.strokeWidth}
                                    className={cn(activeWeight.className)}
                                  />
                                  {activeWeight.label}
                                </span>
                              </SelectTrigger>
                              <SelectContent align="start">
                                {LINE_FONT_WEIGHTS.map((weight) => (
                                  <SelectItem key={weight.value} value={String(weight.value)}>
                                    <HugeiconsIcon
                                      icon={TextBoldIcon}
                                      size={16}
                                      strokeWidth={weight.strokeWidth}
                                      className={cn(weight.className)}
                                    />
                                    {weight.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <input
                              type="color"
                              aria-label="Line text colour"
                              value={
                                fullHexColorPattern.test(line.textColor)
                                  ? line.textColor
                                  : DEFAULT_LINE_TEXT_COLOR
                              }
                              onChange={(e) => updateLine(line.id, { textColor: e.target.value })}
                              className="size-8 cursor-pointer overflow-hidden rounded-md border bg-transparent p-0 [&::-moz-color-swatch]:border-none [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-none"
                            />
                            <Select
                              value={line.position}
                              onValueChange={(value) =>
                                updateLine(line.id, {
                                  position: value as BadgeLinePosition,
                                })
                              }
                            >
                              <SelectTrigger aria-label="Line alignment" size="sm" className="w-32">
                                <span data-slot="select-value">
                                  <HugeiconsIcon icon={activePosition.icon} size={16} />
                                  {activePosition.label}
                                </span>
                              </SelectTrigger>
                              <SelectContent align="start">
                                {LINE_POSITIONS.map((position) => (
                                  <SelectItem key={position.value} value={position.value}>
                                    <HugeiconsIcon icon={position.icon} size={16} />
                                    {position.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </Row>
                          {lineFontSizeOutOfRange(line.fontSizeMm) ? (
                            <Text variant="muted" className="text-xs text-destructive">
                              Line font size must be {LINE_FONT_SIZE_MIN_MM}–{LINE_FONT_SIZE_MAX_MM}{" "}
                              mm.
                            </Text>
                          ) : null}
                          <Row gap={1} className="flex-wrap">
                            {["name", "email"].map((variable) => (
                              <TemplateVariable
                                key={variable}
                                name={variable}
                                onClick={() => appendVariable(line, variable)}
                              />
                            ))}
                            {fields.map((field) => (
                              <TemplateVariable
                                key={field._id}
                                name={field.key}
                                onClick={() => appendVariable(line, field.key)}
                              />
                            ))}
                          </Row>
                        </Stack>
                      );
                    })}
                  </Stack>

                  {fields.length === 0 ? (
                    <Empty className="border">
                      <EmptyHeader>
                        <EmptyTitle>No custom variables yet</EmptyTitle>
                        <EmptyDescription>This event has no custom fields yet.</EmptyDescription>
                      </EmptyHeader>
                    </Empty>
                  ) : null}
                </Stack>
              </CardContent>
            </Card>

            <form.Subscribe
              selector={(state) => ({
                isSubmitting: state.isSubmitting,
                isDirty: state.isDirty,
              })}
            >
              {({ isSubmitting, isDirty }) => (
                <Button
                  type="submit"
                  className="w-full"
                  disabled={isSubmitting || (templateSaved && !isDirty)}
                >
                  {isSubmitting ? "Saving…" : "Save template"}
                </Button>
              )}
            </form.Subscribe>
          </Stack>
        </form.AppForm>
      </form>
    );
  },
});
