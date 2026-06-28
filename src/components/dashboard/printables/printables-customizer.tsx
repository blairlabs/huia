import { useMemo, useState } from "react";
import { useStore } from "@tanstack/react-form";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowDown01Icon,
  ArrowUp01Icon,
  Delete02Icon,
  OrientationImageLandscapeToPotraitIcon,
  OrientationImagePotraitToLandscapeIcon,
  PlusSignIcon,
  UnfoldLessIcon,
  UnfoldMoreIcon,
} from "@hugeicons/core-free-icons";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
  ComboboxValue,
} from "@/components/ui/combobox";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { cn } from "@/lib/utils";
import { withForm } from "@/components/forms/form";
import { SponsorLogos } from "./sponsor-logos";
import { BADGE_FONT_FAMILIES } from "./badge-font-assets";
import {
  BADGE_MIN_MM,
  BADGE_SIZE_PRESETS,
  DEFAULT_BADGE_CONFIG,
  maxBadgeHeightMm,
  maxBadgeWidthMm,
} from "./types";
import type { BadgeConfig, BadgeLine, BadgeLinePosition, BadgeLineSize } from "./types";

type Field = { _id: Id<"participantFields">; label: string; key: string };
type SponsorLogo = { storageId: Id<"_storage">; url: string };
type SectionKey = "size" | "display" | "lines" | "sponsors";

const SECTION_KEYS: SectionKey[] = ["size", "display", "lines", "sponsors"];
const LINE_POSITIONS: { value: BadgeLinePosition; label: string }[] = [
  { value: "top", label: "Top" },
  { value: "middle", label: "Middle" },
  { value: "bottom", label: "Bottom" },
];
const LINE_SIZES: { value: BadgeLineSize; label: string }[] = [
  { value: "xs", label: "XS" },
  { value: "sm", label: "S" },
  { value: "md", label: "M" },
  { value: "lg", label: "L" },
  { value: "xl", label: "XL" },
];

const variableChipClassName =
  "inline-flex items-center rounded-md bg-background px-1.5 py-0.5 font-mono text-xs text-foreground ring-1 ring-foreground/10";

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

function Section({
  sectionId,
  title,
  open,
  onOpenChange,
  children,
}: {
  sectionId: SectionKey;
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
}) {
  const headingId = `${sectionId}-heading`;

  return (
    <Collapsible open={open} onOpenChange={onOpenChange} className="rounded-lg data-open:bg-muted">
      <CollapsibleTrigger className="flex min-h-10 w-full cursor-pointer items-center justify-between rounded-lg px-3 text-left">
        <span id={headingId} className="text-sm font-medium">
          {title}
        </span>
        <HugeiconsIcon
          icon={ArrowDown01Icon}
          size={16}
          className={cn("text-muted-foreground transition-transform", open && "rotate-180")}
        />
      </CollapsibleTrigger>
      <CollapsibleContent aria-labelledby={headingId} className="px-3 pb-3">
        {children}
      </CollapsibleContent>
    </Collapsible>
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
    size: "md",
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
  },
  // fallow-ignore-next-line complexity
  render: function PrintablesCustomizerForm({
    form,
    eventId,
    fields,
    sponsorLogos,
    templateSaved,
    orgAccentColor,
  }) {
    const config = useStore(form.store, (state) => state.values);
    const fontOptions = useMemo(() => {
      const families = [...BADGE_FONT_FAMILIES] as string[];
      return config.fontFamily && !families.includes(config.fontFamily)
        ? [config.fontFamily, ...families]
        : families;
    }, [config.fontFamily]);
    const [openSections, setOpenSections] = useState<Record<SectionKey, boolean>>({
      size: true,
      display: true,
      lines: true,
      sponsors: false,
    });
    const allOpen = SECTION_KEYS.every((key) => openSections[key]);

    const activePresetIndex = useMemo(() => {
      const index = BADGE_SIZE_PRESETS.findIndex(
        (p) =>
          (p.widthMm === config.badgeWidthMm && p.heightMm === config.badgeHeightMm) ||
          (p.heightMm === config.badgeWidthMm && p.widthMm === config.badgeHeightMm),
      );
      return index === -1 ? "custom" : String(index);
    }, [config.badgeWidthMm, config.badgeHeightMm]);

    const isLandscape = config.badgeWidthMm >= config.badgeHeightMm;
    const maxWidth = maxBadgeWidthMm(config.paperSize);
    const maxHeight = maxBadgeHeightMm(config.paperSize);
    const outOfRange = (mm: number, max: number) =>
      !Number.isFinite(mm) || mm < BADGE_MIN_MM || mm > max;

    function setSection(key: SectionKey, open: boolean) {
      setOpenSections((current) => ({ ...current, [key]: open }));
    }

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
      <Card>
        <CardHeader>
          <CardTitle>Badge design</CardTitle>
          <CardAction>
            <Button
              variant="outline"
              size="icon-sm"
              type="button"
              aria-label={allOpen ? "Collapse all sections" : "Expand all sections"}
              onClick={() => {
                const nextOpen = !allOpen;
                setOpenSections({
                  size: nextOpen,
                  display: nextOpen,
                  lines: nextOpen,
                  sponsors: nextOpen,
                });
              }}
            >
              <HugeiconsIcon icon={allOpen ? UnfoldLessIcon : UnfoldMoreIcon} size={16} />
            </Button>
          </CardAction>
        </CardHeader>
        <form
          className="contents"
          onSubmit={(e) => {
            e.preventDefault();
            void form.handleSubmit();
          }}
        >
          <form.AppForm>
            <CardContent>
              <Stack gap={4}>
                <Section
                  sectionId="size"
                  title="Size & paper"
                  open={openSections.size}
                  onOpenChange={(open) => setSection("size", open)}
                >
                  <Stack gap={4}>
                    <Stack gap={2}>
                      <Label htmlFor="paper-size">Paper size</Label>
                      <NativeSelect
                        id="paper-size"
                        className="w-full"
                        value={config.paperSize}
                        onChange={(e) =>
                          form.setFieldValue(
                            "paperSize",
                            e.target.value as BadgeConfig["paperSize"],
                          )
                        }
                      >
                        <NativeSelectOption value="a4">A4</NativeSelectOption>
                        <NativeSelectOption value="a3">A3</NativeSelectOption>
                      </NativeSelect>
                    </Stack>

                    <Stack gap={2}>
                      <Label htmlFor="badge-size">Badge size</Label>
                      <Row gap={2} className="items-center">
                        <NativeSelect
                          id="badge-size"
                          className="flex-1"
                          value={activePresetIndex}
                          onChange={(e) => {
                            if (e.target.value === "custom") return;
                            const preset = BADGE_SIZE_PRESETS[Number(e.target.value)];
                            form.setFieldValue("badgeWidthMm", preset.widthMm);
                            form.setFieldValue("badgeHeightMm", preset.heightMm);
                          }}
                        >
                          {BADGE_SIZE_PRESETS.map((preset, index) => (
                            <NativeSelectOption key={preset.label} value={String(index)}>
                              {preset.label}
                            </NativeSelectOption>
                          ))}
                          <NativeSelectOption value="custom">Custom</NativeSelectOption>
                        </NativeSelect>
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
                      <Row gap={2}>
                        <Stack gap={1} className="flex-1">
                          <Label htmlFor="badge-width" className="text-xs text-muted-foreground">
                            Width (mm)
                          </Label>
                          <Input
                            id="badge-width"
                            type="number"
                            min={BADGE_MIN_MM}
                            max={maxWidth}
                            value={config.badgeWidthMm}
                            aria-invalid={outOfRange(config.badgeWidthMm, maxWidth)}
                            onChange={(e) =>
                              form.setFieldValue("badgeWidthMm", Number(e.target.value))
                            }
                          />
                        </Stack>
                        <Stack gap={1} className="flex-1">
                          <Label htmlFor="badge-height" className="text-xs text-muted-foreground">
                            Height (mm)
                          </Label>
                          <Input
                            id="badge-height"
                            type="number"
                            min={BADGE_MIN_MM}
                            max={maxHeight}
                            value={config.badgeHeightMm}
                            aria-invalid={outOfRange(config.badgeHeightMm, maxHeight)}
                            onChange={(e) =>
                              form.setFieldValue("badgeHeightMm", Number(e.target.value))
                            }
                          />
                        </Stack>
                      </Row>
                      {(outOfRange(config.badgeWidthMm, maxWidth) ||
                        outOfRange(config.badgeHeightMm, maxHeight)) && (
                        <Text variant="muted" className="text-xs text-destructive">
                          Width must be {BADGE_MIN_MM}–{maxWidth} mm and height {BADGE_MIN_MM}–
                          {maxHeight} mm for {config.paperSize.toUpperCase()}.
                        </Text>
                      )}
                    </Stack>
                  </Stack>
                </Section>

                <Section
                  sectionId="display"
                  title="Display"
                  open={openSections.display}
                  onOpenChange={(open) => setSection("display", open)}
                >
                  <Stack gap={4}>
                    <form.AppField name="showLogo">
                      {(field) => <field.SwitchField id="show-logo" label="Logo" inline />}
                    </form.AppField>
                    <form.AppField name="cutGuides">
                      {(field) => <field.SwitchField id="cut-guides" label="Cut guides" inline />}
                    </form.AppField>
                    <Row className="items-center justify-between gap-2">
                      <Label htmlFor="accent-mode">Accent colour</Label>
                      <NativeSelect
                        id="accent-mode"
                        value={config.accentMode}
                        onChange={(e) =>
                          form.setFieldValue(
                            "accentMode",
                            e.target.value as BadgeConfig["accentMode"],
                          )
                        }
                      >
                        <NativeSelectOption value="organization">
                          Organisation colour
                        </NativeSelectOption>
                        <NativeSelectOption value="custom">Custom colour</NativeSelectOption>
                        <NativeSelectOption value="none">None</NativeSelectOption>
                      </NativeSelect>
                    </Row>
                    {config.accentMode === "custom" ? (
                      <Row gap={2}>
                        <input
                          type="color"
                          aria-label="Custom accent colour"
                          value={config.accentColorOverride ?? orgAccentColor}
                          onChange={(e) =>
                            form.setFieldValue("accentColorOverride", e.target.value)
                          }
                          className="size-8 cursor-pointer overflow-hidden rounded-md border bg-transparent p-0 [&::-moz-color-swatch]:border-none [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-none"
                        />
                        <Input
                          value={config.accentColorOverride ?? orgAccentColor}
                          onChange={(e) =>
                            form.setFieldValue("accentColorOverride", e.target.value)
                          }
                          aria-label="Custom accent colour hex code"
                          className="w-32"
                        />
                      </Row>
                    ) : null}

                    <Row className="items-center justify-between gap-2">
                      <Label htmlFor="badge-font">Font</Label>
                      <Combobox
                        items={fontOptions}
                        value={config.fontFamily}
                        onValueChange={(value) =>
                          form.setFieldValue("fontFamily", (value as string) ?? "")
                        }
                      >
                        <ComboboxTrigger
                          render={
                            <Button
                              id="badge-font"
                              variant="outline"
                              className="w-44 justify-between"
                            />
                          }
                        >
                          <ComboboxValue placeholder="Select font" />
                        </ComboboxTrigger>
                        <ComboboxContent align="end">
                          <ComboboxInput showTrigger={false} placeholder="Search fonts" />
                          <ComboboxList>
                            {(font: string) => (
                              <ComboboxItem key={font} value={font}>
                                {font}
                              </ComboboxItem>
                            )}
                          </ComboboxList>
                          <ComboboxEmpty>No fonts found.</ComboboxEmpty>
                        </ComboboxContent>
                      </Combobox>
                    </Row>
                  </Stack>
                </Section>

                <Section
                  sectionId="lines"
                  title="Lines"
                  open={openSections.lines}
                  onOpenChange={(open) => setSection("lines", open)}
                >
                  <Stack gap={4}>
                    <Row className="items-center justify-between gap-3">
                      <Text variant="muted">
                        Use variables like <TemplateVariable name="name" />.
                      </Text>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setLines([...config.lines, newLine(config.lines.length)])}
                      >
                        <HugeiconsIcon icon={PlusSignIcon} size={14} />
                        Add line
                      </Button>
                    </Row>

                    <Stack gap={2}>
                      {config.lines.map((line, index) => (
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
                          <Row gap={2}>
                            <NativeSelect
                              value={line.position}
                              onChange={(e) =>
                                updateLine(line.id, {
                                  position: e.target.value as BadgeLinePosition,
                                })
                              }
                              aria-label="Line position"
                              className="flex-1"
                            >
                              {LINE_POSITIONS.map((position) => (
                                <NativeSelectOption key={position.value} value={position.value}>
                                  {position.label}
                                </NativeSelectOption>
                              ))}
                            </NativeSelect>
                            <NativeSelect
                              value={line.size}
                              onChange={(e) =>
                                updateLine(line.id, { size: e.target.value as BadgeLineSize })
                              }
                              aria-label="Line size"
                              className="w-20"
                            >
                              {LINE_SIZES.map((size) => (
                                <NativeSelectOption key={size.value} value={size.value}>
                                  {size.label}
                                </NativeSelectOption>
                              ))}
                            </NativeSelect>
                          </Row>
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
                      ))}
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
                </Section>

                <Section
                  sectionId="sponsors"
                  title="Sponsor logos"
                  open={openSections.sponsors}
                  onOpenChange={(open) => setSection("sponsors", open)}
                >
                  <SponsorLogos
                    eventId={eventId}
                    logos={sponsorLogos}
                    templateSaved={templateSaved}
                    labelledBy="sponsors-heading"
                  />
                </Section>
              </Stack>
            </CardContent>
            <CardFooter>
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
            </CardFooter>
          </form.AppForm>
        </form>
      </Card>
    );
  },
});
