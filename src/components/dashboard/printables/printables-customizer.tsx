import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { useStore } from "@tanstack/react-form";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  OrientationImageLandscapeToPotraitIcon,
  OrientationImagePotraitToLandscapeIcon,
  PlusSignIcon,
  TextAlignCenterIcon,
  TextAlignLeftIcon,
  TextAlignRightIcon,
} from "@hugeicons/core-free-icons";
import type { Id } from "@/convex/_generated/dataModel";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { reorderByDragEvent } from "@/lib/dnd-reorder";
import { withForm } from "@/components/forms/form";
import { FloatingFormSubmit } from "@/components/forms/floating-form-submit";
import { SponsorLogos } from "./sponsor-logos";
import { SortableBadgeLine } from "./badge-line-card";
import { ColorPicker, colorPickerSwatchValue } from "@/components/ui/color-picker";
import { MmInput } from "./mm-input";
import { DEFAULT_LINE_TEXT_COLOR } from "./badge-layout";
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
import type { BadgeConfig, BadgeHorizontalAlignment, BadgeLine } from "./types";

type Field = { _id: Id<"participantFields">; label: string; key: string };
type SponsorLogo = { storageId: Id<"_storage">; order: number; url: string };

const HORIZONTAL_ALIGNMENTS: {
  value: BadgeHorizontalAlignment;
  label: string;
  textIcon: typeof TextAlignLeftIcon;
}[] = [
  { value: "left", label: "Left", textIcon: TextAlignLeftIcon },
  { value: "center", label: "Center", textIcon: TextAlignCenterIcon },
  { value: "right", label: "Right", textIcon: TextAlignRightIcon },
];

function selectedHorizontalAlignment(value: BadgeHorizontalAlignment) {
  return (
    HORIZONTAL_ALIGNMENTS.find((alignment) => alignment.value === value) ?? HORIZONTAL_ALIGNMENTS[1]
  );
}

function lineId() {
  return crypto.randomUUID();
}

function newLine(order: number, lastFontFamily?: string): BadgeLine {
  return {
    id: lineId(),
    template: "{{ name }}",
    position: "middle",
    horizontalAlignment: "center",
    fontFamily: lastFontFamily ?? "IBM Plex Sans",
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
    restoreValues: DEFAULT_BADGE_CONFIG as BadgeConfig,
  },
  render: function PrintablesCustomizerForm({
    form,
    eventId,
    fields,
    sponsorLogos,
    templateSaved,
    orgAccentColor,
    orgSlug,
    restoreValues,
  }) {
    const config = useStore(form.store, (state) => state.values);
    const fontOptions = useMemo(() => [...BADGE_FONT_FAMILIES] as string[], []);

    const sensors = useSensors(
      useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
      useSensor(KeyboardSensor),
    );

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
    const cutGuideRadiusMax = Math.min(
      MAX_CUT_GUIDE_RADIUS_MM,
      Number.isFinite(config.badgeWidthMm) ? config.badgeWidthMm / 2 : MAX_CUT_GUIDE_RADIUS_MM,
      Number.isFinite(config.badgeHeightMm) ? config.badgeHeightMm / 2 : MAX_CUT_GUIDE_RADIUS_MM,
    );
    const outOfRange = (mm: number, max: number) =>
      !Number.isFinite(mm) || mm < BADGE_MIN_MM || mm > max;
    const logoOutOfRange = (mm: number, max: number) =>
      !Number.isFinite(mm) || mm < LOGO_SIZE_MIN_MM || mm > max;
    const layoutValueOutOfRange = (mm: number, min: number, max: number) =>
      !Number.isFinite(mm) || mm < min || mm > max;

    function setLines(lines: BadgeLine[]) {
      form.setFieldValue("lines", reorderLines(lines));
    }

    function updateLine(targetLineId: string, patch: Partial<BadgeLine>) {
      setLines(
        config.lines.map((line) => (line.id === targetLineId ? { ...line, ...patch } : line)),
      );
    }

    function appendVariable(line: BadgeLine, variable: string) {
      updateLine(line.id, {
        template: `${line.template}${line.template.endsWith(" ") || line.template === "" ? "" : " "}{{ ${variable} }}`,
      });
    }

    function handleLineDragEnd(event: DragEndEvent) {
      const reordered = reorderByDragEvent(config.lines, event, (line) => line.id);
      if (!reordered) return;
      setLines(reordered);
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
                    <Select
                      value={config.paperSize}
                      onValueChange={(value) =>
                        form.setFieldValue("paperSize", value as BadgeConfig["paperSize"])
                      }
                    >
                      <SelectTrigger id="paper-size" className="w-full">
                        <span data-slot="select-value">{config.paperSize.toUpperCase()}</span>
                      </SelectTrigger>
                      <SelectContent align="start">
                        <SelectItem value="a4">A4</SelectItem>
                        <SelectItem value="a3">A3</SelectItem>
                      </SelectContent>
                    </Select>
                  </Stack>

                  <Stack gap={2}>
                    <Label htmlFor="sheet-orientation">Orientation</Label>
                    <Select
                      value={config.sheetOrientation}
                      onValueChange={(value) =>
                        form.setFieldValue(
                          "sheetOrientation",
                          value as BadgeConfig["sheetOrientation"],
                        )
                      }
                    >
                      <SelectTrigger id="sheet-orientation" className="w-full">
                        <span data-slot="select-value">
                          <HugeiconsIcon
                            icon={
                              config.sheetOrientation === "portrait"
                                ? OrientationImagePotraitToLandscapeIcon
                                : OrientationImageLandscapeToPotraitIcon
                            }
                            size={16}
                          />
                          {config.sheetOrientation === "portrait" ? "Portrait" : "Landscape"}
                        </span>
                      </SelectTrigger>
                      <SelectContent align="start">
                        <SelectItem value="portrait">
                          <HugeiconsIcon icon={OrientationImagePotraitToLandscapeIcon} size={16} />
                          Portrait
                        </SelectItem>
                        <SelectItem value="landscape">
                          <HugeiconsIcon icon={OrientationImageLandscapeToPotraitIcon} size={16} />
                          Landscape
                        </SelectItem>
                      </SelectContent>
                    </Select>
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
                    <Stack gap={2} className="flex-1">
                      <Label htmlFor="sheet-badge-gap-x">Horizontal gap</Label>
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
                    <Stack gap={2} className="flex-1">
                      <Label htmlFor="sheet-badge-gap-y">Vertical gap</Label>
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
                      <Stack gap={2} className="flex-1">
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
                      <Stack gap={2} className="flex-1">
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
                <CardTitle>Lines</CardTitle>
                <CardAction>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const lastFont = config.lines.at(-1)?.fontFamily;
                      setLines([...config.lines, newLine(config.lines.length, lastFont)]);
                    }}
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

                  <DndContext
                    sensors={sensors}
                    collisionDetection={closestCenter}
                    onDragEnd={handleLineDragEnd}
                  >
                    <SortableContext
                      items={config.lines.map((line) => line.id)}
                      strategy={verticalListSortingStrategy}
                    >
                      <Stack gap={2}>
                        {config.lines.map((line) => (
                          <SortableBadgeLine
                            key={line.id}
                            line={line}
                            fields={fields}
                            fontOptions={fontOptions}
                            onUpdate={(patch) => updateLine(line.id, patch)}
                            onDelete={() =>
                              setLines(config.lines.filter((current) => current.id !== line.id))
                            }
                            onAppendVariable={(variable) => appendVariable(line, variable)}
                          />
                        ))}
                      </Stack>
                    </SortableContext>
                  </DndContext>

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
                      <Label htmlFor="org-logo-alignment">Alignment</Label>
                      <Select
                        value={config.orgLogoAlignment}
                        onValueChange={(value) =>
                          form.setFieldValue("orgLogoAlignment", value as BadgeHorizontalAlignment)
                        }
                      >
                        <SelectTrigger id="org-logo-alignment" className="w-full">
                          <span data-slot="select-value">
                            <HugeiconsIcon
                              icon={selectedHorizontalAlignment(config.orgLogoAlignment).textIcon}
                              size={16}
                            />
                            {selectedHorizontalAlignment(config.orgLogoAlignment).label}
                          </span>
                        </SelectTrigger>
                        <SelectContent align="start">
                          {HORIZONTAL_ALIGNMENTS.map((alignment) => (
                            <SelectItem key={alignment.value} value={alignment.value}>
                              <HugeiconsIcon icon={alignment.textIcon} size={16} />
                              {alignment.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Stack>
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
                        <Stack gap={2} className="flex-1">
                          <Label htmlFor="sponsor-logo-height">Height</Label>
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
                        <Stack gap={2} className="flex-1">
                          <Label htmlFor="sponsor-gap">Gap</Label>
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
                      <Stack gap={2}>
                        <Label htmlFor="sponsor-logo-alignment">Alignment</Label>
                        <Select
                          value={config.sponsorLogoAlignment}
                          onValueChange={(value) =>
                            form.setFieldValue(
                              "sponsorLogoAlignment",
                              value as BadgeHorizontalAlignment,
                            )
                          }
                        >
                          <SelectTrigger id="sponsor-logo-alignment" className="w-full">
                            <span data-slot="select-value">
                              <HugeiconsIcon
                                icon={
                                  selectedHorizontalAlignment(config.sponsorLogoAlignment).textIcon
                                }
                                size={16}
                              />
                              {selectedHorizontalAlignment(config.sponsorLogoAlignment).label}
                            </span>
                          </SelectTrigger>
                          <SelectContent align="start">
                            {HORIZONTAL_ALIGNMENTS.map((alignment) => (
                              <SelectItem key={alignment.value} value={alignment.value}>
                                <HugeiconsIcon icon={alignment.textIcon} size={16} />
                                {alignment.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </Stack>
                      <Stack gap={2}>
                        <Label htmlFor="sponsor-logo-text-gap">Text gap</Label>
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
                      <Select
                        value={config.accentColorSource}
                        onValueChange={(value) =>
                          form.setFieldValue(
                            "accentColorSource",
                            value as BadgeConfig["accentColorSource"],
                          )
                        }
                      >
                        <SelectTrigger id="accent-colour-source" className="w-full">
                          <span data-slot="select-value">
                            {config.accentColorSource === "organization"
                              ? "Organisation colour"
                              : "Custom colour"}
                          </span>
                        </SelectTrigger>
                        <SelectContent align="start">
                          <SelectItem value="organization">Organisation colour</SelectItem>
                          <SelectItem value="custom">Custom colour</SelectItem>
                        </SelectContent>
                      </Select>
                    </Stack>
                    {config.accentColorSource === "custom" ? (
                      <Stack gap={2}>
                        <Label htmlFor="accent-colour">Colour</Label>
                        <ColorPicker
                          id="accent-colour"
                          value={config.accentColorOverride ?? orgAccentColor}
                          fallbackColor={colorPickerSwatchValue(orgAccentColor, "#18181b")}
                          onChange={(next) => form.setFieldValue("accentColorOverride", next)}
                          swatchAriaLabel="Custom accent colour"
                          hexAriaLabel="Custom accent colour hex code"
                        />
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
                      <ColorPicker
                        id="cut-guide-colour"
                        value={config.cutGuideColor}
                        fallbackColor={DEFAULT_BADGE_CONFIG.cutGuideColor}
                        onChange={(next) => form.setFieldValue("cutGuideColor", next)}
                        swatchAriaLabel="Cut guide colour"
                        hexAriaLabel="Cut guide colour hex code"
                      />
                    </Stack>
                    <Row gap={2}>
                      <Stack gap={2} className="flex-1">
                        <Label htmlFor="cut-guide-stroke-width">Line thickness</Label>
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
                      <Stack gap={2} className="flex-1">
                        <Label htmlFor="cut-guide-radius">Corner radius</Label>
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

            <form.Subscribe
              selector={(state) => ({
                isSubmitting: state.isSubmitting,
                isDirty: state.isDirty,
              })}
            >
              {({ isSubmitting, isDirty }) => (
                <FloatingFormSubmit
                  dirty={isDirty}
                  isSubmitting={isSubmitting}
                  label="Save template"
                  pendingLabel="Saving…"
                  restoreLabel="Undo changes"
                  onRestore={() => form.reset(restoreValues)}
                />
              )}
            </form.Subscribe>
          </Stack>
        </form.AppForm>
      </form>
    );
  },
});
