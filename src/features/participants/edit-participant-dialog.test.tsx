// @vitest-environment happy-dom
import { ConvexProvider, ConvexReactClient } from "convex/react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vite-plus/test";
import { EditParticipantDialog } from "@/features/participants/edit-participant-dialog";
import type { ParticipantField, Registration } from "@/features/participants/participant-types";
import { toast } from "@/lib/toast";
import { asId } from "@/shared/ids";
import { itemAt } from "@/shared/item-at-test-helper";

const DIETARY = asId<"participantFields">("dietary");
const NOTES = asId<"participantFields">("notes");
const TALK = asId<"participantFields">("talk");

function textField(
  id: typeof DIETARY,
  label: string,
  type: ParticipantField["type"] = "text",
): ParticipantField {
  return {
    _id: id,
    _creationTime: 0,
    eventId: asId<"events">("event"),
    key: id,
    label,
    type,
    required: false,
    filledBy: "participant",
    order: 0,
    options: [],
    optionsRevision: 0,
    answerCount: 0,
    optionAnswerCounts: {},
    hasAnswers: true,
    updatedAt: 0,
  };
}

const FIELDS = [
  textField(DIETARY, "Dietary needs"),
  textField(NOTES, "Notes"),
  textField(TALK, "Talk topics", "textarea"),
];

const REG: Registration = {
  _id: asId<"registrations">("registration"),
  _creationTime: 0,
  eventId: asId<"events">("event"),
  attendeeName: "Anna Tui",
  attendeeEmail: "ana@example.com",
  fieldValues: {
    [DIETARY]: { labelSnapshot: "Dietary needs", typeSnapshot: "text", value: null },
    [NOTES]: { labelSnapshot: "Notes", typeSnapshot: "text", value: "Arrives late" },
  },
  createdDay: 0,
  createdDayShard: 0,
  nameSortKey: "",
  searchText: "",
  updatedAt: 0,
  ticket: null,
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The input for `field`, a Participant Field id or `name` or `email`. */
function fieldInput(field: string) {
  return document.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    `#participant-registration-${field}`,
  );
}

/** The button whose accessible name is `name`. */
function buttonNamed(name: string) {
  const found = [...document.querySelectorAll("button")].find(
    (candidate) => (candidate.getAttribute("aria-label") ?? candidate.textContent) === name,
  );

  if (!found) throw new Error(`No button named "${name}"`);

  return found;
}

/** The callouts showing what someone else changed meanwhile, in page order. */
function changedMeanwhile() {
  return [...document.querySelectorAll<HTMLElement>('[role="alert"]')];
}

/** Whether `second` comes after `first` in the page. */
function follows(first: Element | null, second: Element | null) {
  return Boolean(
    first && second && first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
}

/** Whether `element` comes after `after` and, when given, before `before`. */
function isBetween(element: Element, after: Element | null, before?: Element | null) {
  return follows(after, element) && (before === undefined || follows(element, before));
}

/** Opens the dialog, answering its saves with `results` in order. */
function openDialog(...results: unknown[]) {
  const convex = new ConvexReactClient("https://example.convex.cloud");
  const save = vi.spyOn(convex, "mutation");

  for (const result of results) save.mockResolvedValueOnce(result);

  const onOpenChange = vi.fn<(open: boolean) => void>();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);

  onTestFinished(async () => {
    act(() => root.unmount());
    document.body.replaceChildren();
    await convex.close();
  });

  const render = (fields: ParticipantField[]) =>
    act(() =>
      root.render(
        <ConvexProvider client={convex}>
          <EditParticipantDialog
            reg={REG}
            fields={fields}
            sessions={[]}
            open
            onOpenChange={onOpenChange}
          />
        </ConvexProvider>,
      ),
    );

  render(FIELDS);

  return {
    onOpenChange,
    save,
    /** Shows a different set of questions, as when someone adds or archives one. */
    showFields: render,
    input: fieldInput,
    changedMeanwhile,
    /** The text of each callout showing what someone else changed meanwhile, in page order. */
    changedMeanwhileText: () => changedMeanwhile().map((callout) => callout.textContent),
    submitLabel: () => document.querySelector('button[type="submit"]')?.textContent,
    click: (name: string) => act(() => buttonNamed(name).click()),
    type: (field: string, value: string) => {
      const element = fieldInput(field);

      act(() => {
        if (!element) throw new Error(`No input for ${field}`);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value")?.set?.call(
          element,
          value,
        );
        element.dispatchEvent(new Event("input", { bubbles: true }));
      });
    },
    submit: () =>
      act(async () => {
        document.querySelector("form")?.requestSubmit();
        await Promise.resolve();
      }),
  };
}

test("saving sends only what this organiser changed, and an answer they emptied as empty", async () => {
  const dialog = openDialog({ kind: "saved" });

  dialog.type("name", "Ana Tui");
  dialog.type(NOTES, "");
  await dialog.submit();

  expect(dialog.save).toHaveBeenCalledExactlyOnceWith(
    expect.anything(),
    {
      registrationId: REG._id,
      attendeeName: "Ana Tui",
      answers: { [NOTES]: "" },
      replacing: { attendeeName: "Anna Tui", answers: { [NOTES]: "Arrives late" } },
    },
    expect.anything(),
  );
  expect(dialog.onOpenChange).toHaveBeenCalledWith(false);
});

test("what someone else changed is shown beneath each clashing field until saving anyway replaces it, and kept if this organiser puts theirs back", async () => {
  const error = vi.spyOn(toast, "error").mockReturnValue();

  const dialog = openDialog(
    {
      kind: "changedMeanwhile",
      stored: { attendeeName: "Anne Tui", answers: { [DIETARY]: "Allergic to nuts" } },
    },
    { kind: "saved" },
  );

  dialog.type("name", "Ana Tui");
  dialog.type(DIETARY, "Vegan");
  await dialog.submit();

  expect(error).not.toHaveBeenCalled();
  expect(dialog.onOpenChange).not.toHaveBeenCalled();

  const [name, dietary, ...others] = dialog.changedMeanwhile();

  expect(others.map((callout) => callout.textContent)).toEqual([]);
  expect(name?.textContent).toBe("Someone changed this while you were editing:Anne TuiUse theirs");
  expect(isBetween(itemAt([name], 0), dialog.input("name"), dialog.input("email"))).toBe(true);
  expect(dietary?.textContent).toBe(
    "Someone changed this while you were editing:Allergic to nutsUse theirs",
  );
  expect(isBetween(itemAt([dietary], 0), dialog.input(DIETARY), dialog.input(NOTES))).toBe(true);
  expect(dialog.input(DIETARY)?.value).toBe("Vegan");
  expect(dialog.submitLabel()).toBe("Save anyway");

  dialog.type(DIETARY, "");

  expect(dialog.changedMeanwhileText()).toEqual([
    "Someone changed this while you were editing:Anne TuiUse theirs",
  ]);
  expect(dialog.submitLabel()).toBe("Save anyway");

  dialog.type("email", "anna@example.com");
  await dialog.submit();

  expect(dialog.save).toHaveBeenLastCalledWith(
    expect.anything(),
    {
      registrationId: REG._id,
      attendeeName: "Ana Tui",
      attendeeEmail: "anna@example.com",
      answers: {},
      replacing: { attendeeName: "Anne Tui", attendeeEmail: "ana@example.com", answers: {} },
    },
    expect.anything(),
  );
  expect(dialog.onOpenChange).toHaveBeenCalledWith(false);
});

test("typing the value someone else saved meanwhile clears its callout", async () => {
  const dialog = openDialog({
    kind: "changedMeanwhile",
    stored: {
      attendeeName: "Anne Tui",
      attendeeEmail: "anne@example.com",
      answers: { [DIETARY]: "Allergic to nuts" },
    },
  });

  dialog.type("name", "Ana Tui");
  dialog.type("email", "anna@example.com");
  dialog.type(DIETARY, "Vegan");
  await dialog.submit();

  expect(dialog.changedMeanwhileText()).toHaveLength(3);

  dialog.type("name", " Anne Tui ");
  dialog.type("email", "Anne@Example.com");

  expect(dialog.changedMeanwhileText()).toEqual([
    "Someone changed this while you were editing:Allergic to nutsUse theirs",
  ]);
  expect(dialog.submitLabel()).toBe("Save anyway");

  dialog.type(DIETARY, "Allergic to nuts");

  expect(dialog.changedMeanwhileText()).toEqual([]);
  expect(dialog.submitLabel()).toBe("Save changes");
});

test("a clash brings its first callout into view and focuses its button, each time it clashes", async () => {
  const scrollIntoView = vi.spyOn(HTMLElement.prototype, "scrollIntoView");

  const dialog = openDialog(
    { kind: "changedMeanwhile", stored: { answers: { [NOTES]: "Leaves early" } } },
    { kind: "changedMeanwhile", stored: { answers: { [NOTES]: "Leaves at noon" } } },
  );

  dialog.type(DIETARY, "Vegan");
  dialog.type(NOTES, "Arrives early");
  await dialog.submit();

  const notes = itemAt(dialog.changedMeanwhile(), 0);

  expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: "nearest" });
  expect(scrollIntoView.mock.contexts).toEqual([notes]);
  expect(document.activeElement).toBe(buttonNamed("Use their value for Notes"));

  act(() => buttonNamed("Cancel").focus());
  await dialog.submit();

  expect(scrollIntoView).toHaveBeenCalledTimes(2);
  expect(document.activeElement).toBe(buttonNamed("Use their value for Notes"));
});

test("someone else's value can't be used while a save is in flight", async () => {
  const { promise: slowSave, resolve: finishSave } = Promise.withResolvers<unknown>();

  const dialog = openDialog(
    { kind: "changedMeanwhile", stored: { answers: { [DIETARY]: "Allergic to nuts" } } },
    slowSave,
  );

  dialog.type(DIETARY, "Vegan");
  await dialog.submit();
  await dialog.submit();

  const use = buttonNamed("Use their value for Dietary needs");

  expect(use.disabled).toBe(true);

  dialog.click("Use their value for Dietary needs");

  expect(dialog.input(DIETARY)?.value).toBe("Vegan");
  expect(dialog.changedMeanwhileText()).toEqual([
    "Someone changed this while you were editing:Allergic to nutsUse theirs",
  ]);

  await act(async () => {
    finishSave({ kind: "saved" });
    await slowSave;
  });

  expect(dialog.onOpenChange).toHaveBeenCalledWith(false);
});

test("a long multi-line answer is shown whole in a scrolling callout, and a cleared one as cleared", async () => {
  const talk = `Community energy projects.\n\nHow councils can help. ${"More detail. ".repeat(60)}`;

  const dialog = openDialog({
    kind: "changedMeanwhile",
    stored: { answers: { [NOTES]: null, [TALK]: talk } },
  });

  dialog.type(NOTES, "Arrives early");
  dialog.type(TALK, "Transport");
  await dialog.submit();

  const [notes, talkTopics, ...others] = dialog.changedMeanwhile();

  expect(others.map((callout) => callout.textContent)).toEqual([]);
  expect(notes?.textContent).toBe("Someone cleared this while you were editing.Leave blank");
  expect(isBetween(itemAt([notes], 0), dialog.input(NOTES), dialog.input(TALK))).toBe(true);
  expect(isBetween(itemAt([talkTopics], 0), dialog.input(TALK))).toBe(true);

  const value = talkTopics?.querySelector("p");

  expect(value?.textContent).toBe(talk);
  expect(value?.className).toContain("whitespace-pre-wrap");
  expect(value?.className).toContain("max-h-24");
  expect(value?.className).toContain("overflow-y-auto");
});

test("using someone else's value fills its field and clears its callout", async () => {
  const dialog = openDialog(
    {
      kind: "changedMeanwhile",
      stored: { answers: { [DIETARY]: "Allergic to nuts", [NOTES]: null } },
    },
    { kind: "saved" },
  );

  dialog.type(DIETARY, "Vegan");
  dialog.type(NOTES, "Arrives early");
  await dialog.submit();

  dialog.click("Use their value for Dietary needs");

  expect(dialog.input(DIETARY)?.value).toBe("Allergic to nuts");
  expect(dialog.changedMeanwhileText()).toEqual([
    "Someone cleared this while you were editing.Leave blank",
  ]);
  expect(dialog.submitLabel()).toBe("Save anyway");

  dialog.click("Leave Notes blank");

  expect(dialog.input(NOTES)?.value).toBe("");
  expect(dialog.changedMeanwhileText()).toEqual([]);
  expect(dialog.submitLabel()).toBe("Save changes");

  dialog.type("name", "Ana Tui");
  await dialog.submit();

  expect(dialog.save).toHaveBeenLastCalledWith(
    expect.anything(),
    {
      registrationId: REG._id,
      attendeeName: "Ana Tui",
      answers: { [DIETARY]: "Allergic to nuts", [NOTES]: null },
      replacing: {
        attendeeName: "Anna Tui",
        answers: { [DIETARY]: "Allergic to nuts", [NOTES]: null },
      },
    },
    expect.anything(),
  );
});

test("another clash on saving anyway shows only the fields that clashed this time", async () => {
  const dialog = openDialog(
    { kind: "changedMeanwhile", stored: { answers: { [DIETARY]: "Allergic to nuts" } } },
    { kind: "changedMeanwhile", stored: { answers: { [NOTES]: "Leaves early" } } },
  );

  dialog.type(DIETARY, "Vegan");
  dialog.type(NOTES, "Arrives early");
  await dialog.submit();
  await dialog.submit();

  const [notes, ...others] = dialog.changedMeanwhile();

  expect(others.map((callout) => callout.textContent)).toEqual([]);
  expect(notes?.textContent).toBe(
    "Someone changed this while you were editing:Leaves earlyUse theirs",
  );
  expect(isBetween(itemAt([notes], 0), dialog.input(NOTES), dialog.input(TALK))).toBe(true);
  expect(dialog.submitLabel()).toBe("Save anyway");
});

test("only answers still shown and really changed are sent, with a question added meanwhile as unanswered", async () => {
  const dialog = openDialog({ kind: "saved" });
  const added = asId<"participantFields">("added");

  dialog.type(DIETARY, "Vegan");
  dialog.type(DIETARY, "");
  dialog.type(NOTES, "Arrives early");
  dialog.showFields([textField(DIETARY, "Dietary needs"), textField(added, "Access needs")]);
  dialog.type(added, "Step-free access");
  await dialog.submit();

  expect(dialog.save).toHaveBeenCalledExactlyOnceWith(
    expect.anything(),
    {
      registrationId: REG._id,
      answers: { [added]: "Step-free access" },
      replacing: { answers: { [added]: null } },
    },
    expect.anything(),
  );
});
