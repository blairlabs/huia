import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { HugeiconsIcon } from "@hugeicons/react";
import { Flag01Icon, PlusSignIcon, TextIcon } from "@hugeicons/core-free-icons";
import { buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Stack } from "@/components/layout";
import { reorderByDragEvent } from "@/features/printables/dnd-reorder";
import { SortableBadgeLine } from "@/features/printables/badge-line-card";
import { DEFAULT_LINE_TEXT_COLOR } from "@/features/printables/badge-layout";
import { BADGE_FONT_FAMILIES } from "@/features/printables/badge-font-assets";
import { FieldError, UnitField } from "@/features/printables/unit-field";
import {
  defaultFlagHeightMm,
  MAX_LINE_GAP_MM,
  MIN_LINE_GAP_MM,
} from "@/features/printables/printable-types";
import type {
  BadgeConfig,
  BadgeCountryFlagLine,
  BadgeLine,
  BadgeTextLine,
} from "@/features/printables/printable-types";
import type {
  ParticipantField,
  PrintablesFormApi,
  PrintablesValidationProps,
} from "@/features/printables/printables-form-props";

function lineId() {
  return crypto.randomUUID();
}

function newTextLine(order: number, fontFamily: string | undefined): BadgeTextLine {
  return {
    kind: "text",
    id: lineId(),
    template: "{{ name }}",
    position: "middle",
    horizontalAlignment: "center",
    fontFamily: fontFamily ?? "IBM Plex Sans",
    fontSizePt: 14,
    fontWeight: 400,
    textColor: DEFAULT_LINE_TEXT_COLOR,
    order,
  };
}

function newCountryFlagLine(
  order: number,
  config: BadgeConfig,
  fields: ParticipantField[],
): BadgeCountryFlagLine {
  const countryField = fields.find(
    (field) => field.type === "country" && field.archivedAt === undefined,
  );

  return {
    kind: "countryFlag",
    id: lineId(),
    fieldKey: countryField?.key ?? "",
    position: "middle",
    horizontalAlignment: "center",
    heightMm: defaultFlagHeightMm(config.kind),
    order,
  };
}

function lastFontFamily(lines: BadgeLine[]): string | undefined {
  return lines.findLast((line) => line.kind === "text")?.fontFamily;
}

function reorderLines(lines: BadgeLine[]) {
  return lines.map((line, order) => ({ ...line, order }));
}

export function BadgeLinesCard({
  config,
  form,
  fields,
  fieldIssue,
  hasIssue,
}: {
  config: BadgeConfig;
  form: PrintablesFormApi;
  fields: ParticipantField[];
} & PrintablesValidationProps) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const hasCountryField = fields.some(
    (field) => field.type === "country" && field.archivedAt === undefined,
  );

  function setLines(lines: BadgeLine[]) {
    form.setFieldValue("lines", reorderLines(lines));
  }

  function replaceLine(next: BadgeLine) {
    setLines(config.lines.map((line) => (line.id === next.id ? next : line)));
  }

  function addLine(line: BadgeLine) {
    setLines([...config.lines, line]);
  }

  function handleLineDragEnd(event: DragEndEvent) {
    const reordered = reorderByDragEvent(config.lines, event, (line) => line.id);

    if (!reordered) return;
    setLines(reordered);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Lines</CardTitle>
        <CardAction>
          <DropdownMenu>
            <DropdownMenuTrigger
              type="button"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <HugeiconsIcon icon={PlusSignIcon} size={14} />
              Add line
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onClick={() =>
                  addLine(newTextLine(config.lines.length, lastFontFamily(config.lines)))
                }
              >
                <HugeiconsIcon icon={TextIcon} size={16} />
                Text
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={!hasCountryField}
                onClick={() => addLine(newCountryFlagLine(config.lines.length, config, fields))}
              >
                <HugeiconsIcon icon={Flag01Icon} size={16} />
                {hasCountryField ? "Country flag" : "Country flag (add a Country field first)"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </CardAction>
      </CardHeader>
      <CardContent>
        <Stack gap={4}>
          <UnitField
            label="Line gap"
            path="lineGapMm"
            id="line-gap"
            unit="mm"
            min={MIN_LINE_GAP_MM}
            max={MAX_LINE_GAP_MM}
            step={0.1}
            value={config.lineGapMm}
            onChange={(value) => form.setFieldValue("lineGapMm", value)}
            fieldIssue={fieldIssue}
            hasIssue={hasIssue}
          />
          <FieldError message={fieldIssue("lines")} />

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
                {config.lines.map((line, lineIndex) => (
                  <SortableBadgeLine
                    key={line.id}
                    line={line}
                    lineIndex={lineIndex}
                    fieldIssue={fieldIssue}
                    fields={fields}
                    fontOptions={BADGE_FONT_FAMILIES}
                    onChange={replaceLine}
                    onDelete={() =>
                      setLines(config.lines.filter((current) => current.id !== line.id))
                    }
                  />
                ))}
              </Stack>
            </SortableContext>
          </DndContext>
        </Stack>
      </CardContent>
    </Card>
  );
}
