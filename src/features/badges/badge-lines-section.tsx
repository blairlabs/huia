import type { ReactNode } from "react";
import { PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InlineFieldError } from "@/components/forms/field-errors";
import { SettingsSection } from "@/components/settings/settings-layout";
import { SortableList } from "@/components/sortable-list";
import { BadgeLineRow } from "@/features/badges/badge-line-row";
import { DEFAULT_BADGE_FONT_FAMILY, DEFAULT_LINE_TEXT_COLOR } from "@/features/badges/badge-layout";
import { BADGE_FONT_FAMILIES } from "@/features/badges/badge-font-assets";
import type { BadgeConfig, BadgeLine } from "@/features/badges/badge-types";
import type {
  ParticipantField,
  BadgesFormApi,
  BadgesValidationProps,
} from "@/features/badges/badges-form-props";

function newLine(order: number, lastFontFamily?: string): BadgeLine {
  return {
    id: crypto.randomUUID(),
    template: "{{ name }}",
    position: "middle",
    fontFamily: lastFontFamily ?? DEFAULT_BADGE_FONT_FAMILY,
    fontSizePt: 14,
    fontWeight: 400,
    textColor: DEFAULT_LINE_TEXT_COLOR,
    order,
  };
}

function reorderLines(lines: BadgeLine[]) {
  return lines.map((line, order) => ({ ...line, order }));
}

function noop() {}

/**
 * Renders the sortable badge text line editor with add, delete, edit, and reorder controls bound to the customizer form.
 */
export function BadgeLinesSection({
  config,
  form,
  fields,
  fieldIssue,
}: {
  config: BadgeConfig;
  form: BadgesFormApi;
  fields: ParticipantField[];
} & BadgesValidationProps) {
  const { lines } = config;

  function setLines(next: BadgeLine[]) {
    form.setFieldValue("lines", reorderLines(next));
  }

  function updateLine(targetLineId: string, patch: Partial<BadgeLine>) {
    setLines(lines.map((line) => (line.id === targetLineId ? { ...line, ...patch } : line)));
  }

  function appendVariable(line: BadgeLine, variable: string) {
    updateLine(line.id, {
      template: `${line.template}${line.template.endsWith(" ") || line.template === "" ? "" : " "}{{ ${variable} }}`,
    });
  }

  const lineIndex = (target: BadgeLine) => lines.findIndex((line) => line.id === target.id);

  function renderLine(line: BadgeLine, handle: ReactNode, interactive: boolean) {
    return (
      <BadgeLineRow
        line={line}
        lineIndex={lineIndex(line)}
        handle={handle}
        fieldIssue={fieldIssue}
        fields={fields}
        fontOptions={BADGE_FONT_FAMILIES}
        onUpdate={interactive ? (patch) => updateLine(line.id, patch) : noop}
        onDelete={
          interactive ? () => setLines(lines.filter((current) => current.id !== line.id)) : noop
        }
        onAppendVariable={interactive ? (variable) => appendVariable(line, variable) : noop}
      />
    );
  }

  return (
    <SettingsSection
      title="Lines"
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setLines([...lines, newLine(lines.length, lines.at(-1)?.fontFamily)])}
        >
          <PlusIcon />
          Add line
        </Button>
      }
    >
      <InlineFieldError message={fieldIssue("lines")} />
      {lines.length > 0 ? (
        <SortableList
          items={lines}
          getId={(line) => line.id}
          getLabel={(line) => line.template || `line ${lineIndex(line) + 1}`}
          errorLabel="Could not reorder lines"
          onReorder={(ids) => {
            const byId = new Map(lines.map((line) => [line.id, line]));
            setLines(ids.flatMap((id) => byId.get(id) ?? []));
          }}
          renderItem={(line, handle) => renderLine(line, handle, true)}
          renderOverlay={(line, handle) => renderLine(line, handle, false)}
        />
      ) : null}
    </SettingsSection>
  );
}
