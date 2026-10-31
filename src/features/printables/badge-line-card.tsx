import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  BracketsIcon,
  CustomizeIcon,
  Delete02Icon,
  Flag01Icon,
  GripVerticalIcon,
  TextBoldIcon,
} from "@hugeicons/core-free-icons";
import type { ReactNode } from "react";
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
import {
  Select,
  SelectContent,
  SelectItem,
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
import {
  isBadgeLinePosition,
  type BadgeCountryFlagLine,
  type BadgeLine,
  type BadgeTextLine,
} from "@/features/printables/printable-types";
import { MAX_FLAG_HEIGHT_MM, MIN_FLAG_HEIGHT_MM } from "@/shared/badge-config";
import type { FieldIssueFn, ParticipantField } from "@/features/printables/printables-form-props";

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

function TextLineRow({
  line,
  fields,
  fontOptions,
  fontSizeIssue,
  onChange,
}: {
  line: BadgeTextLine;
  fields: Field[];
  fontOptions: readonly string[];
  fontSizeIssue?: string;
  onChange: (line: BadgeTextLine) => void;
}) {
  function appendVariable(variable: string) {
    const separator = line.template.endsWith(" ") || line.template === "" ? "" : " ";
    onChange({ ...line, template: `${line.template}${separator}{{ ${variable} }}` });
  }

  return (
    <>
      <Input
        value={line.template}
        onChange={(e) => onChange({ ...line, template: e.target.value })}
        aria-label="Line text"
        className="flex-1"
      />
      <BadgeLineVariableMenu fields={fields} onAppendVariable={appendVariable} />
      <LineAppearancePopover>
        <TextLineStyleControls
          line={line}
          fontOptions={fontOptions}
          fontSizeIssue={fontSizeIssue}
          onChange={onChange}
        />
        <LinePlacementControls line={line} onChange={onChange} />
      </LineAppearancePopover>
    </>
  );
}

const NO_FIELD = "";

function CountryFlagLineRow({
  line,
  fields,
  heightIssue,
  onChange,
}: {
  line: BadgeCountryFlagLine;
  fields: Field[];
  heightIssue?: string;
  onChange: (line: BadgeCountryFlagLine) => void;
}) {
  const countryFields = fields.filter(
    (field) => field.type === "country" && field.archivedAt === undefined,
  );

  const savedFieldUnavailable =
    line.fieldKey !== NO_FIELD && !countryFields.some((field) => field.key === line.fieldKey);

  const options = [
    ...(line.fieldKey === NO_FIELD ? [{ label: "Choose a country field", value: NO_FIELD }] : []),
    ...countryFields.map((field) => ({ label: `${field.label} flag`, value: field.key })),
    ...(savedFieldUnavailable
      ? [{ label: "Archived or deleted field", value: line.fieldKey }]
      : []),
  ];

  return (
    <>
      <HugeiconsIcon icon={Flag01Icon} size={16} className="shrink-0 text-muted-foreground" />
      <Select
        items={options}
        value={line.fieldKey}
        onValueChange={(value) => onChange({ ...line, fieldKey: value ?? NO_FIELD })}
      >
        <SelectTrigger aria-label="Flag country field" className="flex-1">
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="start">
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <LineAppearancePopover>
        <Stack gap={1}>
          <Label className="text-xs text-muted-foreground">Height</Label>
          <div className="w-24">
            <UnitInput
              unit="mm"
              min={MIN_FLAG_HEIGHT_MM}
              max={MAX_FLAG_HEIGHT_MM}
              step={1}
              value={line.heightMm}
              invalid={Boolean(heightIssue)}
              ariaLabel="Flag height"
              onChange={(heightMm) => onChange({ ...line, heightMm })}
            />
          </div>
        </Stack>
        <LinePlacementControls line={line} onChange={onChange} />
      </LineAppearancePopover>
    </>
  );
}

function BadgeLineColorControl({
  line,
  onChange,
}: {
  line: BadgeTextLine;
  onChange: (line: BadgeTextLine) => void;
}) {
  return (
    <Stack gap={1}>
      <Label className="text-xs text-muted-foreground">Colour</Label>
      <ColorPicker
        value={line.textColor}
        fallbackColor={DEFAULT_LINE_TEXT_COLOR}
        onChange={(textColor) => onChange({ ...line, textColor })}
        swatchAriaLabel="Line text colour"
        hexAriaLabel="Line text colour hex code"
        hexInputClassName="w-24"
      />
    </Stack>
  );
}

function TextLineStyleControls({
  line,
  fontOptions,
  fontSizeIssue,
  onChange,
}: {
  line: BadgeTextLine;
  fontOptions: readonly string[];
  fontSizeIssue?: string;
  onChange: (line: BadgeTextLine) => void;
}) {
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
              onChange({
                ...line,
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
            onChange={(value) => onChange({ ...line, fontSizePt: value })}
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
                onClick={() => onChange({ ...line, fontWeight: weight.value })}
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
      <BadgeLineColorControl line={line} onChange={onChange} />
    </Row>
  );
}

function LinePlacementControls<Line extends BadgeLine>({
  line,
  onChange,
}: {
  line: Line;
  onChange: (line: Line) => void;
}) {
  const activePosition = selectedLinePosition(line.position);

  return (
    <Row gap={3} className="flex-wrap">
      <Stack gap={1}>
        <Label className="text-xs text-muted-foreground">Position</Label>
        <Select
          value={line.position}
          onValueChange={(value) => {
            if (isBadgeLinePosition(value)) onChange({ ...line, position: value });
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
              onClick={() => onChange({ ...line, horizontalAlignment: alignment.value })}
            >
              <HugeiconsIcon icon={alignment.textIcon} size={14} />
            </Button>
          ))}
        </ButtonGroup>
      </Stack>
    </Row>
  );
}

function LineAppearancePopover({ children }: { children: ReactNode }) {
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
        <Stack gap={3}>{children}</Stack>
      </PopoverContent>
    </Popover>
  );
}

function lineIssueFor(line: BadgeLine, lineIndex: number, fieldIssue: FieldIssueFn) {
  const path = (key: string) => fieldIssue(`lines.${lineIndex}.${key}`);

  if (line.kind === "countryFlag") return path("fieldKey") ?? path("heightMm");

  return path("fontSizePt") ?? path("template") ?? path("fontFamily") ?? path("textColor");
}

export function SortableBadgeLine({
  line,
  lineIndex,
  fieldIssue,
  fields,
  fontOptions,
  onChange,
  onDelete,
}: {
  line: BadgeLine;
  lineIndex: number;
  fieldIssue: FieldIssueFn;
  fields: Field[];
  fontOptions: readonly string[];
  onChange: (line: BadgeLine) => void;
  onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: line.id,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const lineIssue = lineIssueFor(line, lineIndex, fieldIssue);

  return (
    <Stack
      ref={setNodeRef}
      style={style}
      gap={2}
      className={cn("rounded-lg border p-2", isDragging && "z-10 shadow-lg")}
    >
      <Row gap={2} className="items-center">
        <BadgeLineDragHandle attributes={attributes} listeners={listeners} />
        {line.kind === "countryFlag" ? (
          <CountryFlagLineRow
            line={line}
            fields={fields}
            heightIssue={fieldIssue(`lines.${lineIndex}.heightMm`)}
            onChange={onChange}
          />
        ) : (
          <TextLineRow
            line={line}
            fields={fields}
            fontOptions={fontOptions}
            fontSizeIssue={fieldIssue(`lines.${lineIndex}.fontSizePt`)}
            onChange={onChange}
          />
        )}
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
      {lineIssue ? (
        <Text variant="muted" className="text-xs text-destructive">
          {lineIssue}
        </Text>
      ) : null}
    </Stack>
  );
}
