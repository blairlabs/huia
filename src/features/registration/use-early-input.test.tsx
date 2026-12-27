// @vitest-environment happy-dom
import { convexQuery } from "@convex-dev/react-query";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import { act } from "react";
import type { ReactNode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { beforeEach, expect, onTestFinished, test, vi } from "vite-plus/test";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { api } from "@/convex/_generated/api";
import {
  clearCheckoutAttempt,
  questionSnapshots,
  saveRegistrationDraft,
} from "@/features/registration/checkout-attempt";
import { RegistrationForm } from "@/features/registration/registration-form";
import { useEarlyInput } from "@/features/registration/use-early-input";
import { asId } from "@/shared/ids";
import { participantFieldTypeSchema } from "@/shared/participant-fields";
import type { ParticipantFieldType } from "@/shared/participant-fields";

const event = {
  _id: asId<"events">("event"),
  slug: "tech-night",
  name: "Tech Night",
  status: "open" as const,
  description: undefined,
  location: undefined,
  latitude: undefined,
  longitude: undefined,
  startDate: undefined,
  endDate: undefined,
  startTime: undefined,
  endTime: undefined,
  contactEmail: undefined,
  ticketPriceCents: 0,
  capacity: 10,
  waitlistConfirmationText: undefined,
  spotsRemaining: 10,
  imageUrl: null,
  imageSrcSet: null,
};

/** For every question type, what the browser puts in its input early and the answer the form then sends. */
const earlyAnswers = {
  text: { entered: "Blue", sent: "Blue" },
  textarea: { entered: "Two\nlines", sent: "Two\nlines" },
  select: { entered: "New Zealand", sent: { optionId: "nz", label: "New Zealand" } },
  checkbox: { entered: true, sent: true },
  phone: { entered: "0215550100", sent: { country: "NZ", text: "0215550100" } },
} satisfies Record<ParticipantFieldType, { entered: string | boolean; sent: unknown }>;

function question(id: string, type: ParticipantFieldType) {
  return {
    _id: asId<"participantFields">(id),
    label: id,
    type,
    required: false,
    options: [{ id: "nz", label: "New Zealand" }],
  };
}

const fields = [
  ...participantFieldTypeSchema.options.map((type) => question(type, type)),
  question("unmatched", "select"),
];

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("isSecureContext", true);
});

/** Makes a container that joins the page only once it is hydrated, as the spam check's code loads after that and would otherwise change the server's HTML. */
function addContainer(html = "") {
  const container = document.createElement("div");
  container.innerHTML = html;
  onTestFinished(() => container.remove());

  return container;
}

async function registrationPage() {
  const convex = new ConvexReactClient("https://example.convex.cloud");
  onTestFinished(async () => await convex.close());
  const requestChallenge = vi.spyOn(convex, "mutation").mockReturnValue(new Promise(() => {}));

  const queryClient = new QueryClient({
    defaultOptions: { queries: { queryFn: () => new Promise(() => {}) } },
  });

  queryClient.setQueryData(convexQuery(api.organizations.getPublicPage, {}).queryKey, null);

  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <RegistrationForm
          event={event}
          fields={fields}
          onBack={() => undefined}
          onVerifyingChange={() => undefined}
        />
      ),
    }),
    history: createMemoryHistory(),
  });

  await router.load();

  const page = (
    <QueryClientProvider client={queryClient}>
      <ConvexProvider client={convex}>
        <RouterProvider router={router} />
      </ConvexProvider>
    </QueryClientProvider>
  );

  return { convex, page, requestChallenge };
}

function hydratePage(container: HTMLElement, page: ReactNode) {
  let root: Root | undefined;

  act(() => {
    root = hydrateRoot(container, page);
  });

  onTestFinished(() => act(() => root?.unmount()));
  document.body.append(container);
}

function input(container: HTMLElement, name: string) {
  const element = container.querySelector<HTMLInputElement>(`[name="${name}"]`);

  if (!element) throw new Error(`The form has no input named ${name}.`);

  return element;
}

/** Enters a Verification code through the setter React watches, so the change reaches it. */
function enterCode(container: HTMLElement, code: string) {
  const slot = container.querySelector("[data-slot=otp-field-input]");
  Reflect.set(HTMLInputElement.prototype, "value", code, slot);
  slot?.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Puts `entered` in an input as a visitor or autofill does before the page's code runs, when nothing listens for changes. */
function enterEarly(container: HTMLElement, name: string, entered: string | boolean) {
  const element = input(container, name);

  if (element.type === "checkbox") element.checked = Boolean(entered);
  else element.value = String(entered);
}

test("details entered before the page is ready stay in the form and are sent with the registration", async () => {
  const { convex, page, requestChallenge } = await registrationPage();
  const container = addContainer(renderToString(page));
  enterEarly(container, "attendeeName", "Mere Tane");
  enterEarly(container, "attendeeEmail", "mere@example.com");
  enterEarly(container, "answers.unmatched", "Atlantis");

  for (const type of participantFieldTypeSchema.options) {
    enterEarly(container, `answers.${type}`, earlyAnswers[type].entered);
  }

  hydratePage(container, page);

  expect(input(container, "attendeeName").value).toBe("Mere Tane");
  expect(input(container, "answers.textarea").value).toBe("Two\nlines");
  expect(input(container, "answers.checkbox").checked).toBe(true);
  expect(container.querySelector("#field-select")?.textContent).toBe("New Zealand");
  expect(container.querySelector("#field-unmatched")?.textContent).toBe("Select…");

  const sendAction = vi
    .spyOn(convex, "action")
    .mockResolvedValue({ kind: "code-rejected", message: "That code has expired" });

  vi.stubGlobal("fetch", () =>
    Promise.resolve(Response.json({ email: "mere@example.com", verificationRequest: "request" })),
  );

  await vi.waitFor(() => expect(requestChallenge).toHaveBeenCalled());

  const solved = { detail: { state: "verified", payload: "solved" } };
  container.querySelector("altcha-widget")?.dispatchEvent(new CustomEvent("statechange", solved));

  await act(async () => {
    container.querySelector<HTMLButtonElement>("button[type=submit]")?.click();
    await vi.waitFor(() => expect(container.querySelector("[data-slot=otp-field]")).not.toBeNull());
  });

  await act(async () => {
    enterCode(container, "123456");
    await vi.waitFor(() => expect(container.textContent).toContain("That code has expired"));
  });

  expect(sendAction.mock.calls[0]?.[1]).toMatchObject({
    attendeeName: "Mere Tane",
    attendeeEmail: "mere@example.com",
    answers: {
      ...Object.fromEntries(Object.entries(earlyAnswers).map(([type, { sent }]) => [type, sent])),
      unmatched: null,
    },
  });
});

test("details entered before the page is ready win over saved details, which fill in the rest", async () => {
  saveRegistrationDraft(event.slug, {
    attendeeName: "Saved name",
    attendeeEmail: "saved@example.com",
    answers: {
      text: "Saved text",
      textarea: "Saved long text",
      select: earlyAnswers.select.sent,
      checkbox: false,
    },
    discountCode: "",
    questions: questionSnapshots(fields),
  });

  onTestFinished(() => clearCheckoutAttempt(event.slug));

  const { page } = await registrationPage();
  const container = addContainer(renderToString(page));
  enterEarly(container, "attendeeName", "Mere Tane");
  enterEarly(container, "answers.text", "Blue");
  enterEarly(container, "answers.checkbox", true);

  hydratePage(container, page);

  expect(input(container, "attendeeName").value).toBe("Mere Tane");
  expect(input(container, "answers.text").value).toBe("Blue");
  expect(input(container, "answers.checkbox").checked).toBe(true);
  expect(input(container, "attendeeEmail").value).toBe("saved@example.com");
  expect(input(container, "answers.textarea").value).toBe("Saved long text");
  expect(container.querySelector("#field-select")?.textContent).toBe("New Zealand");
});

test("a form nobody has touched stays empty and shows no errors", async () => {
  const { page } = await registrationPage();
  const container = addContainer(renderToString(page));

  hydratePage(container, page);

  expect(input(container, "attendeeName").value).toBe("");
  expect(input(container, "answers.checkbox").checked).toBe(false);
  expect(container.querySelector("[aria-invalid=true]")).toBeNull();
});

type Keep = Parameters<typeof useEarlyInput>[0];

/** A form whose fields already have values. */
function FilledForm({ keep }: { keep: Keep }) {
  return (
    <form ref={useEarlyInput(keep)}>
      <Input name="attendeeName" defaultValue="Saved name" />
      <div>
        <Checkbox name="photos" defaultChecked />
      </div>
    </form>
  );
}

test("values the server filled in are kept as cleared", () => {
  const keep = vi.fn<Keep>();
  const container = addContainer(renderToString(<FilledForm keep={keep} />));
  input(container, "attendeeName").value = "";
  input(container, "photos").checked = false;

  hydratePage(container, <FilledForm keep={keep} />);

  expect(keep.mock.calls).toEqual([
    ["attendeeName", ""],
    ["photos", false],
  ]);
});

test("a form opened on a page that is ready keeps nothing", () => {
  const keep = vi.fn<Keep>();
  const root = createRoot(addContainer());
  onTestFinished(() => act(() => root.unmount()));

  act(() => root.render(<FilledForm keep={keep} />));

  expect(keep).not.toHaveBeenCalled();
});
