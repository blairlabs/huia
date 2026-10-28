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
import { Button, buttonVariants } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { cn } from "@/lib/utils";
import {
  DEFAULT_LINE_TEXT_COLOR,
  LINE_FONT_SIZE_MAX_PT,
  LINE_FONT_SIZE_MIN_PT,
  LINE_FONT_SIZE_STEP_PT,
} from "@/components/dashboard/printables/badge-layout";
import { ColorPicker } from "@/components/ui/color-picker";
import { UnitInput } from "@/components/dashboard/printables/unit-input";
import {
  HORIZONTAL_ALIGNMENTS,
  LINE_FONT_WEIGHTS,
  LINE_POSITIONS,
  selectedLinePosition,
} from "@/components/dashboard/printables/constants";
import {
  badgeFontWeights,
  closestBadgeFontWeight,
} from "@/components/dashboard/printables/badge-font-assets";
import { isBadgeLinePosition, type BadgeLine } from "@/components/dashboard/printables/types";
import type { ParticipantField } from "@/components/dashboard/printables/printables-form-props";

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
    <DropdownMenu>
      <DropdownMenuTrigger
        type="button"
        className={cn(
          buttonVariants({ variant: "ghost", size: "icon-sm" }),
          "shrink-0 text-muted-foreground",
        )}
        aria-label="Insert variable"
      >
        <HugeiconsIcon icon={BracketsIcon} size={16} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {["name", "email"].map((variable) => (
          <DropdownMenuItem key={variable} onClick={() => onAppendVariable(variable)}>
            <span className="font-mono text-xs">{`{{ ${variable} }}`}</span>
          </DropdownMenuItem>
        ))}
        {fields.map((field) => (
          <DropdownMenuItem key={field._id} onClick={() => onAppendVariable(field.key)}>
            <span className="font-mono text-xs">{`{{ ${field.key} }}`}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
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
  // A saved weight the family lacks shows as the nearest face it has.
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
            <span data-slot="select-value">{line.fontFamily}</span>
          </SelectTrigger>
          <SelectContent align="start">
            {fontOptions.map((font) => (
              <SelectItem key={font} value={font}>
                {font}
              </SelectItem>
            ))}
          </SelectContent>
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
        <ButtonGroup>
          {LINE_FONT_WEIGHTS.filter((weight) => availableWeights.includes(weight.value)).map(
            (weight) => (
              <Button
                key={weight.value}
                type="button"
                variant={selectedWeight === weight.value ? "default" : "outline"}
                size="icon-sm"
                aria-label={weight.label}
                aria-pressed={selectedWeight === weight.value}
                onClick={() => onUpdate({ fontWeight: weight.value })}
              >
                <HugeiconsIcon
                  icon={TextBoldIcon}
                  size={14}
                  strokeWidth={weight.strokeWidth}
                  className={cn(selectedWeight !== weight.value && weight.className)}
                />
              </Button>
            ),
          )}
        </ButtonGroup>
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
      </Stack>
      <Stack gap={1}>
        <Label className="text-xs text-muted-foreground">Alignment</Label>
        <ButtonGroup>
          {HORIZONTAL_ALIGNMENTS.map((alignment) => (
            <Button
              key={alignment.value}
              type="button"
              variant={line.horizontalAlignment === alignment.value ? "default" : "outline"}
              size="icon-sm"
              aria-label={alignment.label}
              aria-pressed={line.horizontalAlignment === alignment.value}
              onClick={() => onUpdate({ horizontalAlignment: alignment.value })}
            >
              <HugeiconsIcon icon={alignment.textIcon} size={14} />
            </Button>
          ))}
        </ButtonGroup>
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
        type="button"
        className={cn(buttonVariants({ variant: "outline", size: "sm" }), "shrink-0")}
        aria-label="Line appearance settings"
      >
        <HugeiconsIcon icon={CustomizeIcon} size={16} />
        Appearance
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-3">
        <BadgeLineStyleControls
          line={line}
          fontOptions={fontOptions}
          fontSizeIssue={fontSizeIssue}
          onUpdate={onUpdate}
        />
      </PopoverContent>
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
