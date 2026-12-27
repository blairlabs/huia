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
import { renderToString } from "react-dom/server";
import { beforeEach, expect, onTestFinished, test, vi } from "vite-plus/test";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { api } from "@/convex/_generated/api";
import { RegistrationForm } from "@/features/registration/registration-form";
import { useEarlyInput } from "@/features/registration/use-early-input";
import { asId } from "@/shared/ids";
import { participantFieldTypeSchema } from "@/shared/participant-fields";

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

/** One question of every type, each with its type as its id. */
const fields = participantFieldTypeSchema.options.map((type) => ({
  _id: asId<"participantFields">(type),
  label: type,
  type,
  required: false,
  options: [{ id: "one", label: "One" }],
}));

/** Stands in for the spam check, which would add its own elements to the server's HTML. */
customElements.define(
  "altcha-widget",
  class extends HTMLElement {
    configure() {}

    getState() {
      return "unverified";
    }

    setState() {}

    verify() {}

    reset() {}
  },
);

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

function addContainer(html = "") {
  const container = document.createElement("div");
  container.innerHTML = html;
  document.body.append(container);
  onTestFinished(() => container.remove());

  return container;
}

async function registrationPage() {
  const convex = new ConvexReactClient("https://example.convex.cloud");
  onTestFinished(async () => await convex.close());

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

  return { convex, page };
}

async function hydratePage(container: HTMLElement, page: ReactNode) {
  const root = await act(async () => {
    await Promise.resolve();

    return hydrateRoot(container, page);
  });

  onTestFinished(() => act(() => root.unmount()));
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

/** Fills the form as a visitor does before the page's code runs, when nothing listens for changes. */
function fillEarly(container: HTMLElement) {
  input(container, "attendeeName").value = "Mere Tane";
  input(container, "attendeeEmail").value = "mere@example.com";
  input(container, "answers.textarea").value = "Two\nlines";
  input(container, "answers.phone").value = "0215550100";
  input(container, "answers.checkbox").checked = true;
}

test("details entered before the page is ready stay in the form and are sent with the registration", async () => {
  const { convex, page } = await registrationPage();
  const container = addContainer(renderToString(page));
  fillEarly(container);

  await hydratePage(container, page);

  expect(input(container, "attendeeName").value).toBe("Mere Tane");
  expect(input(container, "attendeeEmail").value).toBe("mere@example.com");
  expect(input(container, "answers.textarea").value).toBe("Two\nlines");
  expect(container.querySelector<HTMLInputElement>("[type=tel]")?.value).toBe("021 555 0100");
  expect(input(container, "answers.checkbox").checked).toBe(true);

  const sendAction = vi
    .spyOn(convex, "action")
    .mockResolvedValue({ kind: "code-rejected", message: "That code has expired" });

  vi.stubGlobal("fetch", () =>
    Promise.resolve(Response.json({ email: "mere@example.com", verificationRequest: "request" })),
  );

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
      textarea: "Two\nlines",
      phone: { country: "NZ", text: "021 555 0100" },
      checkbox: true,
    },
  });
});

test("a form nobody has touched stays empty and shows no errors", async () => {
  const { page } = await registrationPage();
  const container = addContainer(renderToString(page));

  await hydratePage(container, page);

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

test("values the server filled in are kept as cleared", async () => {
  const keep = vi.fn<Keep>();
  const container = addContainer(renderToString(<FilledForm keep={keep} />));
  input(container, "attendeeName").value = "";
  input(container, "photos").checked = false;

  await hydratePage(container, <FilledForm keep={keep} />);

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

test.each(fields)("a $type question's input is named after its answer", async ({ _id }) => {
  const { page } = await registrationPage();

  expect(renderToString(page)).toContain(`name="answers.${_id}"`);
});
