/// <reference types="node" />
import { readFile } from "node:fs/promises";
import { Effect } from "effect";
import Papa from "papaparse";
import type { Download, Page } from "playwright-core";
import type { DiscountCode, EventKey, EventPlan } from "./cast.ts";
import { inBrowser } from "./browser.ts";
import { workAround } from "./ledger.ts";
import type { HeldTicket } from "./ledger.ts";
import type { StaffAccount } from "./services.ts";
import { StoryError, readTable } from "./world.ts";
import type { World } from "./world.ts";

/** Leaves a settings field, which saves it, and gives the page time to do so. */
export async function saveField(page: Page): Promise<void> {
  await page.keyboard.press("Tab");
  await page.waitForTimeout(700);
}

/** Waits for the page to stop loading, so that a click is not lost. The Check-in page keeps loading while it looks for a camera, so the wait is short. */
async function settle(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle", { timeout: 2_000 }).catch(() => undefined);
}

/** Opens one of an event's dashboard pages, such as `/check-in`. */
export async function openEventPage(
  world: World,
  page: Page,
  key: EventKey,
  path: string,
): Promise<void> {
  await page.goto(
    `${world.services.appUrl}/dashboard/events/${world.eventIds.get(key) ?? ""}${path}`,
  );
  await page.locator("main").getByRole("heading", { level: 1 }).waitFor();
  await settle(page);
}

/** Signs the first admin in with their password. */
export const signInAsAdmin = (world: World, page: Page) =>
  inBrowser(world, "Sign in with a password", async () => {
    const { appUrl, admin } = world.services;

    await page.goto(`${appUrl}/login`);
    await settle(page);
    await page.getByRole("textbox", { name: "Email" }).fill(admin.email);
    await page.getByRole("textbox", { name: "Password" }).fill(admin.password);
    await page.getByRole("button", { name: "Sign in with password" }).click();
    await page.waitForURL(`${appUrl}/dashboard**`);
  });

const TOO_MANY_SIGN_INS = "Too many attempts. Wait a minute, then try again.";

/** Longest a helper waits before trying to sign in again; the app allows three sign-ins every 10 seconds from one network. */
const SIGN_IN_PAUSE_MS = 10_500;

/**
 * Signs a helper in through the local sign-in issuer, waiting and trying again if the venue's network has had too many sign-ins.
 *
 * @returns Nothing, or fails with `StoryError` when the sign-in never finishes.
 */
export const signInAsHelper = (world: World, page: Page, account: StaffAccount) =>
  inBrowser(world, "Sign in with SSO", async () => {
    const { appUrl } = world.services;
    const accountButton = page.getByRole("button", { name: account.email });
    const refusal = page.getByText(TOO_MANY_SIGN_INS).first();

    await page.goto(`${appUrl}/login`);
    await settle(page);

    for (;;) {
      await page.getByRole("button", { name: /^Continue with / }).click();
      await accountButton.or(refusal).first().waitFor();

      if (await accountButton.isVisible()) break;

      world.ledger.browserRefusals.shown += 1;
      workAround(
        world.ledger,
        "A helper waited and signed in again. All helpers share one network, which may sign in three times every 10 seconds",
      );
      world.ledger.refusals.push({
        step: "Sign in with SSO",
        message: TOO_MANY_SIGN_INS,
        cause: "too many sign-ins from this network",
      });
      await page.waitForTimeout(SIGN_IN_PAUSE_MS);
      await page.reload();
      await settle(page);
    }

    await accountButton.click();
    await page.waitForURL(`${appUrl}/**`);
    await settle(page);
  });

/** Gives someone who has signed in the Helper role, on the Access page. */
export const grantHelperRole = (world: World, page: Page, account: StaffAccount) =>
  inBrowser(world, "Give someone the Helper role", async () => {
    await page.goto(`${world.services.appUrl}/dashboard/access`);
    await page
      .getByRole("row", { name: account.email })
      .getByRole("button", { name: "Actions", exact: true })
      .click();
    await page.getByRole("menuitem", { name: "Edit" }).click();
    await page.getByRole("dialog").getByRole("combobox", { name: "Role" }).click();
    await page.getByRole("option", { name: "Helper" }).click();
    await page.getByRole("button", { name: "Save changes" }).click();
    await page.getByText("Helper access granted").waitFor();
  });

async function addQuestions(page: Page, key: EventKey): Promise<void> {
  const dialog = page.getByRole("dialog", { name: "Add participant field" });

  const add = async (label: string, fill: () => Promise<void>) => {
    await page.getByRole("button", { name: "Add field" }).first().click();
    await dialog.getByRole("textbox", { name: "Label" }).fill(label);
    await fill();
    await dialog.getByRole("button", { name: "Add field" }).click();
    await dialog.waitFor({ state: "hidden" });
  };

  if (key === "conference") {
    /** One of each kind that the fair doesn't ask. */
    for (const [label, type] of [
      ["Anything we should know", "Long text"],
      ["Photos of me are fine", "Checkbox"],
      ["Mobile", "Phone"],
    ] as const) {
      await add(label, async () => {
        await dialog.getByRole("combobox", { name: "Type" }).click();
        await page.getByRole("option", { name: type }).click();
      });
    }

    return;
  }

  await add("Dietary requirements", () =>
    dialog.getByRole("checkbox", { name: "Required" }).click(),
  );
  await add("Workshop", async () => {
    await dialog.getByRole("combobox", { name: "Type" }).click();
    await page.getByRole("option", { name: "Dropdown" }).click();

    for (const option of ["Pottery", "Weaving"]) {
      await dialog.getByRole("button", { name: "Add option" }).click();
      await page.keyboard.type(option);
    }
  });
}

async function addDiscountCodes(page: Page, codes: readonly DiscountCode[]): Promise<void> {
  const dialog = page.getByRole("dialog", { name: "New discount code" });

  for (const { code, percent, maxUses } of codes) {
    await page.getByRole("button", { name: "Add code" }).first().click();
    await dialog.getByRole("textbox", { name: "Code" }).fill(code);
    await dialog.getByRole("textbox", { name: "Percent" }).fill(String(percent));

    if (maxUses !== null) {
      await dialog.getByRole("textbox", { name: "Max uses" }).fill(String(maxUses));
    }

    await dialog.getByRole("button", { name: "Create code" }).click();
    await dialog.waitFor({ state: "hidden" });
  }
}

/** Reads the new event's ID from the database, where the dashboard's address gives only its text. */
const readEventId = Effect.fnUntraced(function* (world: World, { name }: EventPlan) {
  const events = yield* readTable(world.services, "events");
  const event = events.find((candidate) => candidate.name === name);

  if (event) return event._id;

  return yield* new StoryError({
    operation: "Create an event",
    reason: "Unexpected",
    message: `${name} was created on the dashboard but is not in the database.`,
  });
});

/**
 * Creates one event through the dashboard, from its name to opening registrations.
 *
 * @returns Nothing, or fails with `StoryError` when a page never shows what it should.
 */
export const createEvent = Effect.fn("createEvent")(function* (
  world: World,
  page: Page,
  plan: EventPlan,
) {
  const { appUrl } = world.services;

  yield* inBrowser(world, "Create an event", async () => {
    await page.goto(`${appUrl}/dashboard/events`);
    await settle(page);
    await page.getByRole("button", { name: "New event" }).first().click();
    await page.getByRole("textbox", { name: "Event name" }).fill(plan.name);
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await page.waitForURL(/\/dashboard\/events\/[a-z0-9]{20,}/);
  });

  const created = yield* readEventId(world, plan);

  world.eventIds.set(plan.key, created);

  yield* inBrowser(world, "Set an event up", async () => {
    await openEventPage(world, page, plan.key, "/settings");
    await page.getByRole("button", { name: "Starts" }).click();
    await page.getByRole("button", { name: "Go to the Next Month" }).click();
    await page.getByRole("gridcell").getByRole("button", { name: /15th/ }).click();
    await saveField(page);

    if (plan.capacity !== null) {
      await openEventPage(world, page, plan.key, "/settings/registration");
      await page.getByRole("switch", { name: "Limit capacity" }).click();
      await page.getByRole("textbox", { name: "Capacity" }).fill(String(plan.capacity));
      await saveField(page);
    }

    if (plan.key === "fair" || plan.key === "conference") {
      await openEventPage(world, page, plan.key, "/settings/registration");
      await addQuestions(page, plan.key);
    }

    if (plan.priceCents > 0) {
      await openEventPage(world, page, plan.key, "/settings/pricing");
      await page.getByRole("switch", { name: "Paid event" }).click();
      await page.getByRole("textbox", { name: "Ticket price" }).fill(String(plan.priceCents / 100));
      await saveField(page);
      await openEventPage(world, page, plan.key, "/settings/discounts");
      await addDiscountCodes(page, plan.discountCodes);
    }

    for (const session of plan.sessions.slice(1)) {
      await openEventPage(world, page, plan.key, "/settings/check-in");
      await page.getByRole("button", { name: "Add session" }).click();
      await page.getByRole("textbox", { name: "Session name" }).fill(session);
      await page.getByRole("dialog").getByRole("button", { name: "Add session" }).click();
      await page.getByText(session, { exact: true }).first().waitFor();
    }
  });

  yield* inBrowser(world, "Publish an event", async () => {
    await openEventPage(world, page, plan.key, "");
    await page.getByRole("button", { name: "Publish" }).click();
    await page.getByRole("radio", { name: /Open registrations/ }).click();
    await page.getByRole("button", { name: "Open registrations" }).click();
    await page.getByRole("dialog", { name: "Publish this event?" }).waitFor({ state: "hidden" });
    await page.locator("main").getByText("Open", { exact: true }).waitFor();
  });
});

/** Deletes one participant from the Participants page. */
export const deleteParticipant = (world: World, page: Page, key: EventKey, email: string) =>
  inBrowser(world, "Delete a participant", async () => {
    await openEventPage(world, page, key, "/participants");
    await page.getByRole("searchbox", { name: "Search participants" }).fill(email);

    const row = page.getByRole("row", { name: email });

    await row.getByRole("button", { name: "Actions", exact: true }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Delete participant" }).click();
    await row.waitFor({ state: "detached" });
  });

/** Opens the dialog that edits one participant and leaves it open. */
export const openEditParticipant = (world: World, page: Page, key: EventKey, email: string) =>
  inBrowser(world, "Open a participant to edit", async () => {
    await openEventPage(world, page, key, "/participants");
    await page.getByRole("searchbox", { name: "Search participants" }).fill(email);
    await page
      .getByRole("row", { name: email })
      .getByRole("button", { name: "Actions", exact: true })
      .click();
    await page.getByRole("menuitem", { name: "Edit" }).click();

    const dialog = page.getByRole("dialog", { name: "Edit participant" });

    await dialog.getByRole("textbox", { name: "Name" }).waitFor();

    return dialog;
  });

/** Finds someone on the check-in page and presses the "Check in" button beside their name. */
export const checkInByHand = (world: World, page: Page, { event, email, name }: HeldTicket) =>
  inBrowser(world, "Check someone in by hand", async () => {
    await openEventPage(world, page, event, "/check-in");
    await page.getByRole("textbox", { name: "Search participants" }).fill(email);

    /** The smallest box with both the name and the button is that person's row. */
    const inRow = (button: string) =>
      page
        .locator("div")
        .filter({ has: page.getByText(name, { exact: true }) })
        .filter({ has: page.getByRole("button", { name: button, exact: true }) })
        .last()
        .getByRole("button", { name: button, exact: true });

    await inRow("Check in").click();
    await inRow("Undo").waitFor();
    await settle(page);
    await page.waitForTimeout(1_000);
  });

/** Signs out from the menu in the corner of the dashboard. */
export const signOut = (world: World, page: Page) =>
  inBrowser(world, "Sign out", async () => {
    await page.locator('[data-slot="sidebar-footer"]').getByRole("button").first().click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await page.waitForURL((url) => url.pathname === "/");
  });

/** Writes and sends an email to every participant of an event. */
export const sendCampaign = (
  world: World,
  page: Page,
  key: EventKey,
  { subject, text }: { readonly subject: string; readonly text: string },
) =>
  inBrowser(world, "Email every participant", async () => {
    await openEventPage(world, page, key, "/communications/new");
    await page.getByRole("textbox", { name: "Subject" }).fill(subject);
    await page.getByRole("textbox", { name: "Message" }).click();
    await page.keyboard.type(text);
    await page.getByRole("button", { name: "Send now" }).click();
    await page.waitForURL((url) => !url.pathname.endsWith("/new"));
  });

async function readDownload(page: Page, start: () => Promise<void>): Promise<Buffer> {
  const [download] = await Promise.all<[Promise<Download>, Promise<void>]>([
    page.waitForEvent("download", { timeout: 60_000 }),
    start(),
  ]);

  return await readFile(await download.path());
}

function requirePdf(step: string, file: Buffer): Effect.Effect<void, StoryError> {
  if (file.subarray(0, 5).toString() === "%PDF-" && file.length > 1_000) return Effect.void;

  return Effect.fail(
    new StoryError({
      operation: step,
      reason: "Unexpected",
      message: `"${step}" downloaded ${file.length} bytes that are not a PDF.`,
    }),
  );
}

/**
 * Downloads the badges of everyone on the first page of participants, and the door list, as PDFs.
 *
 * @returns How many badges the Badges page offers to print, or `StoryError` when a download is not a PDF.
 */
export const exportBadgesAndDoorList = Effect.fn("exportBadgesAndDoorList")(function* (
  world: World,
  page: Page,
  key: EventKey,
) {
  const { badges, offered } = yield* inBrowser(world, "Export the badges", async () => {
    await openEventPage(world, page, key, "/badges");

    const label = await page
      .getByRole("button", { name: /^Print all badges \([1-9]\d*\)$/ })
      .textContent();

    await openEventPage(world, page, key, "/participants");
    await page.getByRole("checkbox", { name: "Select all" }).click();
    await page.getByRole("button", { name: "Print badges" }).click();

    return {
      offered: Number(/\d+/.exec(label ?? "")?.[0]),
      badges: await readDownload(page, () =>
        page.getByRole("button", { name: "Download PDF" }).click(),
      ),
    };
  });

  yield* requirePdf("Export the badges", badges);

  const doorList = yield* inBrowser(world, "Export the door list", async () => {
    await openEventPage(world, page, key, "/check-in");
    await page.getByRole("button", { name: "Print door list" }).click();

    return await readDownload(page, () =>
      page.getByRole("button", { name: "Download PDF" }).click(),
    );
  });

  yield* requirePdf("Export the door list", doorList);

  return offered;
});

/** Makes another check-in session the active one, from the Check-in page. */
export const switchSession = (world: World, page: Page, key: EventKey, session: string) =>
  inBrowser(world, "Switch the check-in session", async () => {
    await openEventPage(world, page, key, "/check-in");
    await page.getByRole("combobox", { name: "Active" }).click();
    await page.getByRole("option", { name: session }).click();
    await page.getByText(new RegExp(session)).first().waitFor();
    await settle(page);
  });

/** What the dashboard shows an organiser about an event. */
export type DashboardTotals = {
  readonly registrations: number;
  readonly checkedIn: number;
  readonly revenueCents: number | null;
};

function numberAfter(label: string, snapshot: string): number | null {
  const shown = new RegExp(`text: ${label}\\n\\s*- paragraph: "?([^"\\n]+)`).exec(snapshot)?.[1];

  if (shown === undefined) return null;

  const digits = shown.split("/")[0]?.replaceAll(/[\s,$]/g, "") ?? "";

  return digits === "" ? null : Number(digits);
}

/** Reads the totals on an event's overview page. */
export const readDashboard = (world: World, page: Page, key: EventKey) =>
  inBrowser(world, "Read the event overview", async (): Promise<DashboardTotals> => {
    await openEventPage(world, page, key, "");

    const main = page.locator("main");

    await main.getByText("Attendance").waitFor();

    const snapshot = await main.ariaSnapshot();
    const revenue = numberAfter("Revenue", snapshot);

    return {
      registrations: numberAfter("Registrations", snapshot) ?? Number.NaN,
      checkedIn: numberAfter("Checked in", snapshot) ?? Number.NaN,
      revenueCents: revenue === null ? null : Math.round(revenue * 100),
    };
  });

/** A row of a CSV export, by column name. */
export type CsvRow = Readonly<Record<string, string>>;

const parseCsv = (file: Buffer): CsvRow[] =>
  Papa.parse<CsvRow>(file.toString("utf8").replace(/^\uFEFF/, ""), {
    header: true,
    skipEmptyLines: true,
  }).data;

/** Exports an event's participants from the Participants page, as the file and as its rows. */
export const downloadParticipants = (world: World, page: Page, key: EventKey) =>
  inBrowser(world, "Export the participants", async () => {
    await openEventPage(world, page, key, "/participants");

    const file = await readDownload(page, () =>
      page.getByRole("button", { name: "Export" }).click(),
    );

    return { file: file.toString("utf8"), rows: parseCsv(file) };
  });

/** Exports an event's participants from the Participants page. */
export const exportParticipants = (world: World, page: Page, key: EventKey) =>
  Effect.map(downloadParticipants(world, page, key), ({ rows }) => rows);

/** Puts a table into the CSV form a spreadsheet saves. */
export const csvOf = (rows: readonly (readonly string[])[]) =>
  rows.map((row) => row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(",")).join("\r\n");

/** Chooses a file in the import dialog. */
const chooseImportFile = async (world: World, page: Page, key: EventKey, csv: string) => {
  await openEventPage(world, page, key, "/participants");
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Import" }).click();

  const dialog = page.getByRole("dialog", { name: "Import participants" });

  await dialog.getByLabel("CSV file").setInputFiles({
    name: "participants.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv),
  });

  return dialog;
};

/**
 * Imports a CSV file of participants through the dialog.
 *
 * @returns The dialog's own summary, such as "40 / 40 processed · 40 imported · 0 failed", and the rows it refused.
 */
export const importParticipants = (
  world: World,
  page: Page,
  key: EventKey,
  csv: string,
  { sendsEmail }: { readonly sendsEmail: boolean },
) =>
  inBrowser(world, "Import participants", async () => {
    const dialog = await chooseImportFile(world, page, key, csv);

    if (sendsEmail) await dialog.getByRole("checkbox", { name: /Send registration/ }).click();

    await dialog.getByRole("button", { name: "Import", exact: true }).click();

    const summary = dialog.getByText(/^(\d+) \/ \1 processed/);

    await summary.waitFor({ timeout: 120_000 });

    return {
      summary: await summary.innerText(),
      refused: await dialog.getByRole("row").filter({ hasNotText: "Reason" }).allInnerTexts(),
    };
  });

/** Chooses a file that is too long to import, and waits for the page to say how long it may be. */
export const readImportLimit = (world: World, page: Page, key: EventKey, csv: string) =>
  inBrowser(world, "Import too long a file", async () => {
    await chooseImportFile(world, page, key, csv);

    const refusal = page.getByText(/^Cannot update more than \d+ registrations at once/).first();

    await refusal.waitFor();

    return Number(/more than (\d+) registrations/.exec(await refusal.innerText())?.[1]);
  });

/** Writes an email to every participant and schedules it for `sendAt`, written as `2026-12-31T19:00`. */
export const scheduleCampaign = (
  world: World,
  page: Page,
  key: EventKey,
  {
    subject,
    text,
    sendAt,
  }: { readonly subject: string; readonly text: string; readonly sendAt: string },
) =>
  inBrowser(world, "Schedule an email", async () => {
    const [day = "", time = ""] = sendAt.split("T");

    await openEventPage(world, page, key, "/communications/new");
    await page.getByRole("textbox", { name: "Subject" }).fill(subject);
    await page.getByRole("textbox", { name: "Message" }).click();
    await page.keyboard.type(text);
    await page.getByRole("switch", { name: "Schedule for later" }).click();
    await page.getByRole("button", { name: "Send at" }).click();
    await page.locator(`[data-day="${day}"]`).getByRole("button").first().click();
    await page.getByPlaceholder("HH:MM").fill(time);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Tab");

    /** Everything the form says before the organiser commits to a time. */
    const form = await page.locator("main").innerText();

    await page.getByRole("button", { name: "Schedule email", exact: true }).click();
    await page.waitForURL((url) => !url.pathname.endsWith("/new"));
    await page.getByRole("link", { name: subject }).click();

    const said = page.getByText(/^Scheduled for/).first();

    await said.waitFor();

    return { form, said: await said.innerText() };
  });

/** Exports the organisation's audit log. */
export const exportAuditLog = (world: World, page: Page) =>
  inBrowser(world, "Export the audit log", async () => {
    await page.goto(`${world.services.appUrl}/dashboard/settings/audit-log`);
    await settle(page);

    return parseCsv(
      await readDownload(page, () => page.getByRole("button", { name: "Export" }).click()),
    );
  });
