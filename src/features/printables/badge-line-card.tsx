import { Fragment } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  BracketsIcon,
  CustomizeIcon,
  Delete02Icon,
  GripVerticalIcon,
  TextBoldIcon,
} from "@hugeicons/core-free-icons";
import type { DraggableAttributes } from "@dnd-kit/core";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem, ToggleGroupSeparator } from "@/components/ui/toggle-group";
import { Menu, MenuPopup, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverPopup, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { cn } from "@/lib/utils";
import {
  DEFAULT_LINE_TEXT_COLOR,
  LINE_FONT_SIZE_MAX_PT,
  LINE_FONT_SIZE_MIN_PT,
  LINE_FONT_SIZE_STEP_PT,
} from "@/features/printables/badge-layout";
import { ColorPicker } from "@/components/ui/color-picker";
import { UnitInput } from "@/features/printables/unit-input";
import {
  HORIZONTAL_ALIGNMENTS,
  LINE_FONT_WEIGHTS,
  LINE_POSITIONS,
  selectedLinePosition,
} from "@/features/printables/badge-constants";
import { badgeFontWeights, closestBadgeFontWeight } from "@/features/printables/badge-font-assets";
import { isBadgeLinePosition, type BadgeLine } from "@/features/printables/printable-types";
import type { ParticipantField } from "@/features/printables/printables-form-props";

type Field = ParticipantField;

function BadgeLineDragHandle({
  attributes,
  listeners,
}: {
  attributes: DraggableAttributes;
  listeners: ReturnType<typeof useSortable>["listeners"];
}) {
  return (
    <button
      type="button"
      aria-label="Drag to reorder"
      className="cursor-grab touch-none text-muted-foreground hover:text-foreground active:cursor-grabbing"
      {...attributes}
      {...listeners}
    >
      <HugeiconsIcon icon={GripVerticalIcon} size={16} />
    </button>
  );
}

function BadgeLineVariableMenu({
  fields,
  onAppendVariable,
}: {
  fields: Field[];
  onAppendVariable: (variable: string) => void;
}) {
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button variant="ghost" size="icon-sm" className="shrink-0 text-muted-foreground" />
        }
        aria-label="Insert variable"
      >
        <HugeiconsIcon icon={BracketsIcon} size={16} />
      </MenuTrigger>
      <MenuPopup align="end">
        {["name", "email"].map((variable) => (
          <MenuItem key={variable} onClick={() => onAppendVariable(variable)}>
            <span className="font-mono text-xs">{`{{ ${variable} }}`}</span>
          </MenuItem>
        ))}
        {fields.map((field) => (
          <MenuItem key={field._id} onClick={() => onAppendVariable(field.key)}>
            <span className="font-mono text-xs">{`{{ ${field.key} }}`}</span>
          </MenuItem>
        ))}
      </MenuPopup>
    </Menu>
  );
}

function BadgeLineHeaderRow({
  line,
  fields,
  fontOptions,
  fontSizeIssue,
  dragAttributes,
  dragListeners,
  onUpdate,
  onDelete,
  onAppendVariable,
}: {
  line: BadgeLine;
  fields: Field[];
  fontOptions: readonly string[];
  fontSizeIssue?: string;
  dragAttributes: DraggableAttributes;
  dragListeners: ReturnType<typeof useSortable>["listeners"];
  onUpdate: (patch: Partial<BadgeLine>) => void;
  onDelete: () => void;
  onAppendVariable: (variable: string) => void;
}) {
  return (
    <Row gap={2} className="items-center">
      <BadgeLineDragHandle attributes={dragAttributes} listeners={dragListeners} />
      <Input
        value={line.template}
        onChange={(e) => onUpdate({ template: e.target.value })}
        aria-label="Line text"
        className="flex-1"
      />
      <BadgeLineVariableMenu fields={fields} onAppendVariable={onAppendVariable} />
      <BadgeLineAppearancePopover
        line={line}
        fontOptions={fontOptions}
        fontSizeIssue={fontSizeIssue}
        onUpdate={onUpdate}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Remove line"
        onClick={onDelete}
      >
        <HugeiconsIcon icon={Delete02Icon} size={16} />
      </Button>
    </Row>
  );
}

function BadgeLineColorControl({
  line,
  onUpdate,
}: {
  line: BadgeLine;
  onUpdate: (patch: Partial<BadgeLine>) => void;
}) {
  return (
    <Stack gap={1}>
      <Label className="text-xs text-muted-foreground">Colour</Label>
      <ColorPicker
        value={line.textColor}
        fallbackColor={DEFAULT_LINE_TEXT_COLOR}
        onChange={(textColor) => onUpdate({ textColor })}
        swatchAriaLabel="Line text colour"
        hexAriaLabel="Line text colour hex code"
        hexInputClassName="w-24"
      />
    </Stack>
  );
}

function BadgeLineStyleControls({
  line,
  fontOptions,
  fontSizeIssue,
  onUpdate,
}: {
  line: BadgeLine;
  fontOptions: readonly string[];
  fontSizeIssue?: string;
  onUpdate: (patch: Partial<BadgeLine>) => void;
}) {
  const activePosition = selectedLinePosition(line.position);
  const availableWeights = badgeFontWeights(line.fontFamily);
  const selectedWeight = closestBadgeFontWeight(line.fontFamily, line.fontWeight);

  return (
    <Row gap={3} className="flex-wrap">
      <Stack gap={1}>
        <Label className="text-xs text-muted-foreground">Font</Label>
        <Select
          value={line.fontFamily}
          onValueChange={(value) => {
            if (value) {
              onUpdate({
                fontFamily: value,
                fontWeight: closestBadgeFontWeight(value, line.fontWeight),
              });
            }
          }}
        >
          <SelectTrigger aria-label="Line font" size="sm" className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectPopup align="start">
            {fontOptions.map((font) => (
              <SelectItem key={font} value={font}>
                {font}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      </Stack>
      <Stack gap={1}>
        <Label className="text-xs text-muted-foreground">Size</Label>
        <div className="w-24">
          <UnitInput
            unit="pt"
            min={LINE_FONT_SIZE_MIN_PT}
            max={LINE_FONT_SIZE_MAX_PT}
            step={LINE_FONT_SIZE_STEP_PT}
            value={line.fontSizePt}
            invalid={Boolean(fontSizeIssue)}
            ariaLabel="Line font size"
            onChange={(value) => onUpdate({ fontSizePt: value })}
          />
        </div>
      </Stack>
      <Stack gap={1}>
        <Label className="text-xs text-muted-foreground">Weight</Label>
        <ToggleGroup
          aria-label="Line font weight"
          variant="outline"
          size="sm"
          value={[String(selectedWeight)]}
          onValueChange={(next) => {
            const weight = LINE_FONT_WEIGHTS.find(
              (candidate) => String(candidate.value) === next[0],
            );

            if (weight) onUpdate({ fontWeight: weight.value });
          }}
        >
          {LINE_FONT_WEIGHTS.filter((weight) => availableWeights.includes(weight.value)).map(
            (weight, index) => (
              <Fragment key={weight.value}>
                {index > 0 ? <ToggleGroupSeparator /> : null}
                <ToggleGroupItem value={String(weight.value)} aria-label={weight.label}>
                  <HugeiconsIcon
                    icon={TextBoldIcon}
                    size={14}
                    strokeWidth={weight.strokeWidth}
                    className={cn(selectedWeight !== weight.value && weight.className)}
                  />
                </ToggleGroupItem>
              </Fragment>
            ),
          )}
        </ToggleGroup>
      </Stack>
      <BadgeLineColorControl line={line} onUpdate={onUpdate} />
      <Stack gap={1}>
        <Label className="text-xs text-muted-foreground">Position</Label>
        <Select
          value={line.position}
          onValueChange={(value) => {
            if (isBadgeLinePosition(value)) onUpdate({ position: value });
          }}
        >
          <SelectTrigger aria-label="Line position" size="sm" className="w-28">
            <SelectValue className="flex items-center gap-2">
              {() => (
                <>
                  <HugeiconsIcon icon={activePosition.icon} size={16} />
                  {activePosition.label}
                </>
              )}
            </SelectValue>
          </SelectTrigger>
          <SelectPopup align="start">
            {LINE_POSITIONS.map((position) => (
              <SelectItem key={position.value} value={position.value}>
                <HugeiconsIcon icon={position.icon} size={16} />
                {position.label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      </Stack>
      <Stack gap={1}>
        <Label className="text-xs text-muted-foreground">Alignment</Label>
        <ToggleGroup
          aria-label="Line alignment"
          variant="outline"
          size="sm"
          value={[line.horizontalAlignment]}
          onValueChange={(next) => {
            const alignment = HORIZONTAL_ALIGNMENTS.find(
              (candidate) => candidate.value === next[0],
            );

            if (alignment) onUpdate({ horizontalAlignment: alignment.value });
          }}
        >
          {HORIZONTAL_ALIGNMENTS.map((alignment, index) => (
            <Fragment key={alignment.value}>
              {index > 0 ? <ToggleGroupSeparator /> : null}
              <ToggleGroupItem value={alignment.value} aria-label={alignment.label}>
                <HugeiconsIcon icon={alignment.textIcon} size={14} />
              </ToggleGroupItem>
            </Fragment>
          ))}
        </ToggleGroup>
      </Stack>
    </Row>
  );
}

function BadgeLineAppearancePopover({
  line,
  fontOptions,
  fontSizeIssue,
  onUpdate,
}: {
  line: BadgeLine;
  fontOptions: readonly string[];
  fontSizeIssue?: string;
  onUpdate: (patch: Partial<BadgeLine>) => void;
}) {
  return (
    <Popover>
      <PopoverTrigger
        render={<Button variant="outline" size="sm" className="shrink-0" />}
        aria-label="Line appearance settings"
      >
        <HugeiconsIcon icon={CustomizeIcon} size={16} />
        Appearance
      </PopoverTrigger>
      <PopoverPopup align="end" className="w-80">
        <BadgeLineStyleControls
          line={line}
          fontOptions={fontOptions}
          fontSizeIssue={fontSizeIssue}
          onUpdate={onUpdate}
        />
      </PopoverPopup>
    </Popover>
  );
}

export function SortableBadgeLine({
  line,
  lineIndex,
  fieldIssue,
  fields,
  fontOptions,
  onUpdate,
  onDelete,
  onAppendVariable,
}: {
  line: BadgeLine;
  lineIndex: number;
  fieldIssue: (path: string) => string | undefined;
  fields: Field[];
  fontOptions: readonly string[];
  onUpdate: (patch: Partial<BadgeLine>) => void;
  onDelete: () => void;
  onAppendVariable: (variable: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: line.id,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const fontSizePath = `lines.${lineIndex}.fontSizePt`;
  const fontSizeIssue = fieldIssue(fontSizePath);

  const lineIssue =
    fontSizeIssue ??
    fieldIssue(`lines.${lineIndex}.template`) ??
    fieldIssue(`lines.${lineIndex}.fontFamily`) ??
    fieldIssue(`lines.${lineIndex}.textColor`);

  return (
    <Stack
      ref={setNodeRef}
      style={style}
      gap={2}
      className={cn("rounded-lg border p-2", isDragging && "z-10 shadow-lg")}
    >
      <BadgeLineHeaderRow
        line={line}
        fields={fields}
        fontOptions={fontOptions}
        fontSizeIssue={fontSizeIssue}
        dragAttributes={attributes}
        dragListeners={listeners}
        onUpdate={onUpdate}
        onDelete={onDelete}
        onAppendVariable={onAppendVariable}
      />
      {lineIssue ? (
        <Text variant="muted" className="text-xs text-destructive">
          {lineIssue}
        </Text>
      ) : null}
    </Stack>
  );
}
