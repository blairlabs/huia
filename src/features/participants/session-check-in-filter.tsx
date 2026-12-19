import { FunnelIcon } from "lucide-react";
import { SegmentedChoice } from "@/components/forms/segmented-choice";
import type { SegmentedChoiceOption } from "@/components/forms/segmented-choice";
import { Row, Stack } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import {
  activeSessionCheckInRules,
  checkInSessionLabel,
  findCheckInSession,
} from "@/shared/check-in-sessions";
import type { CheckInSession } from "@/shared/check-in-sessions";
import type { CheckInFilter, SessionCheckInFilter } from "@/shared/table-page";

type SessionRuleOption = "any" | CheckInFilter;

const SESSION_RULE_OPTIONS: ReadonlyArray<SegmentedChoiceOption<SessionRuleOption>> = [
  { value: "any", label: "Any" },
  { value: "checked-in", label: "Checked in" },
  { value: "not-checked-in", label: "Not checked in" },
];

function filterTriggerLabel(
  sessions: readonly CheckInSession[],
  checkIn: CheckInFilter | undefined,
  sessionCheckIn: SessionCheckInFilter | undefined,
): string {
  const rules = activeSessionCheckInRules(sessions, sessionCheckIn);

  if (rules.length === 1) {
    const [rule] = rules;
    const session = rule ? findCheckInSession(sessions, rule.sessionId) : undefined;

    if (rule && session) {
      return `${checkInSessionLabel(session)}: ${rule.status === "checked-in" ? "Checked in" : "Not checked in"}`;
    }
  }

  if (rules.length > 1) return `Check-in (${rules.length})`;

  if (checkIn === "checked-in") return "Check-in: Any session";

  if (checkIn === "not-checked-in") return "Check-in: None";

  return "Check-in: All";
}

/** Choose an Event-wide Check-in preset or per-session Check-in rules; choosing a per-session rule clears the Event-wide filter, and selecting a preset clears session rules. */
export function SessionCheckInFilterPopover({
  sessions,
  checkIn,
  sessionCheckIn,
  disabled = false,
  onChange,
}: {
  sessions: readonly CheckInSession[];
  checkIn: CheckInFilter | undefined;
  sessionCheckIn: SessionCheckInFilter | undefined;
  disabled?: boolean;
  onChange: (next: {
    checkIn: CheckInFilter | undefined;
    sessionCheckIn: SessionCheckInFilter | undefined;
  }) => void;
}) {
  const activeRules = activeSessionCheckInRules(sessions, sessionCheckIn);
  const hasRules = activeRules.length > 0;
  const hasFilter = checkIn !== undefined || hasRules;
  const preset = hasRules ? null : (checkIn ?? "all");

  function setSessionRule(sessionId: string, status: CheckInFilter | undefined) {
    const next: SessionCheckInFilter = { ...sessionCheckIn };

    if (status === undefined) delete next[sessionId];
    else next[sessionId] = status;

    const remaining = activeSessionCheckInRules(sessions, next);

    onChange({
      checkIn: undefined,
      sessionCheckIn:
        remaining.length > 0
          ? Object.fromEntries(remaining.map((rule) => [rule.sessionId, rule.status]))
          : undefined,
    });
  }

  const triggerLabel = filterTriggerLabel(sessions, checkIn, sessionCheckIn);

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled}
            className="min-w-0 shrink"
            aria-label={`Check-in status: ${triggerLabel}`}
          >
            <FunnelIcon />
            <span className="max-w-24 truncate md:max-w-36 xl:max-w-56">{triggerLabel}</span>
          </Button>
        }
      />
      <PopoverPopup align="start" className="w-[22rem] max-w-[calc(100vw-2rem)]">
        <Stack gap={3}>
          <Row gap={2} className="justify-between">
            <span className="text-sm font-medium">Check-in filter</span>
            {hasFilter ? (
              <Button
                variant="ghost"
                size="xs"
                onClick={() => onChange({ checkIn: undefined, sessionCheckIn: undefined })}
              >
                Reset
              </Button>
            ) : null}
          </Row>

          <Stack gap={2}>
            <Row gap={2} className="flex-wrap">
              <Button
                variant={preset === "all" ? "secondary" : "outline"}
                size="xs"
                aria-pressed={preset === "all"}
                onClick={() => onChange({ checkIn: undefined, sessionCheckIn: undefined })}
              >
                All
              </Button>
              <Button
                variant={preset === "checked-in" ? "secondary" : "outline"}
                size="xs"
                aria-pressed={preset === "checked-in"}
                onClick={() => onChange({ checkIn: "checked-in", sessionCheckIn: undefined })}
              >
                Any session
              </Button>
              <Button
                variant={preset === "not-checked-in" ? "secondary" : "outline"}
                size="xs"
                aria-pressed={preset === "not-checked-in"}
                onClick={() => onChange({ checkIn: "not-checked-in", sessionCheckIn: undefined })}
              >
                None
              </Button>
            </Row>
          </Stack>

          <Separator />

          <Stack gap={2}>
            <Stack gap={3} className="max-h-64 overflow-y-auto pr-1">
              {sessions.map((session) => {
                const value: SessionRuleOption = sessionCheckIn?.[session.id] ?? "any";
                const label = checkInSessionLabel(session);

                return (
                  <Stack key={session.id} gap={1}>
                    <span className="truncate text-sm font-medium" title={label}>
                      {label}
                    </span>
                    <SegmentedChoice
                      size="sm"
                      aria-label={label}
                      options={SESSION_RULE_OPTIONS}
                      value={value}
                      onValueChange={(next) =>
                        setSessionRule(session.id, next === "any" ? undefined : next)
                      }
                    />
                  </Stack>
                );
              })}
            </Stack>
          </Stack>
        </Stack>
      </PopoverPopup>
    </Popover>
  );
}
