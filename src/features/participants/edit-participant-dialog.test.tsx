// @vitest-environment happy-dom
import { ConvexProvider, ConvexReactClient } from "convex/react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vite-plus/test";
import { EditParticipantDialog } from "@/features/participants/edit-participant-dialog";
import type { ParticipantField, Registration } from "@/features/participants/participant-types";
import { toast } from "@/lib/toast";
import { asId } from "@/shared/ids";

const DIETARY = asId<"participantFields">("dietary");
const NOTES = asId<"participantFields">("notes");

function textField(id: typeof DIETARY, label: string): ParticipantField {
  return {
    _id: id,
    _creationTime: 0,
    eventId: asId<"events">("event"),
    key: id,
    label,
    type: "text",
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

const FIELDS = [textField(DIETARY, "Dietary needs"), textField(NOTES, "Notes")];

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
    type: (field: string, value: string) => {
      const input = document.querySelector<HTMLInputElement>(`#participant-registration-${field}`);

      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
          input,
          value,
        );
        input?.dispatchEvent(new Event("input", { bubbles: true }));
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

test("an answer someone else changed is shown before a second save replaces it, and kept if this organiser puts theirs back", async () => {
  const error = vi.spyOn(toast, "error").mockReturnValue();

  const dialog = openDialog(
    { kind: "changedMeanwhile", stored: { answers: { [DIETARY]: "Allergic to nuts" } } },
    { kind: "saved" },
    { kind: "saved" },
  );

  dialog.type(DIETARY, "Vegan");
  await dialog.submit();

  expect(error).toHaveBeenCalledWith(
    'While you were editing: Dietary needs was changed to "Allergic to nuts". Save again to use your version.',
  );
  expect(dialog.onOpenChange).not.toHaveBeenCalled();

  await dialog.submit();

  expect(dialog.save).toHaveBeenLastCalledWith(
    expect.anything(),
    {
      registrationId: REG._id,
      answers: { [DIETARY]: "Vegan" },
      replacing: { answers: { [DIETARY]: "Allergic to nuts" } },
    },
    expect.anything(),
  );
  expect(dialog.onOpenChange).toHaveBeenCalledWith(false);

  dialog.type(DIETARY, "");
  dialog.type("name", "Ana Tui");
  await dialog.submit();

  expect(dialog.save).toHaveBeenLastCalledWith(
    expect.anything(),
    {
      registrationId: REG._id,
      attendeeName: "Ana Tui",
      answers: {},
      replacing: { attendeeName: "Anna Tui", answers: {} },
    },
    expect.anything(),
  );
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
