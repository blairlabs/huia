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
import { PlusSignIcon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Stack } from "@/components/layout";
import { reorderByDragEvent } from "@/lib/dnd-reorder";
import { SortableBadgeLine } from "@/components/dashboard/printables/badge-line-card";
import { DEFAULT_LINE_TEXT_COLOR } from "@/components/dashboard/printables/badge-layout";
import { BADGE_FONT_FAMILIES } from "@/components/dashboard/printables/badge-font-assets";
import { FieldError, MmField } from "@/components/dashboard/printables/mm-field";
import { MAX_LINE_GAP_MM, MIN_LINE_GAP_MM } from "@/components/dashboard/printables/types";
import type { BadgeConfig, BadgeLine } from "@/components/dashboard/printables/types";
import type {
  ParticipantField,
  PrintablesFormApi,
  PrintablesValidationProps,
} from "@/components/dashboard/printables/printables-form-props";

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

  function setLines(lines: BadgeLine[]) {
    form.setFieldValue("lines", reorderLines(lines));
  }

  function updateLine(targetLineId: string, patch: Partial<BadgeLine>) {
    setLines(config.lines.map((line) => (line.id === targetLineId ? { ...line, ...patch } : line)));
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
          <MmField
            label="Line gap"
            path="lineGapMm"
            id="line-gap"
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
  );
}
