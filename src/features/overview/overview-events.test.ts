import { expect, test } from "vite-plus/test";
import { nextUpEvent } from "@/features/overview/overview-events";

test("next up skips Waitlist Events and drafts but keeps closed Events that still need Check-in", () => {
  const closed = { status: "closed", name: "Night Market" } as const;

  expect(
    nextUpEvent([
      { status: "waitlist", name: "Gala" },
      closed,
      { status: "accepting", name: "Meetup" },
    ]),
  ).toBe(closed);
  expect(nextUpEvent([{ status: "draft", name: "Hackathon" }])).toBeNull();
});
