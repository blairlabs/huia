import { describe, expect, it } from "vite-plus/test";
import { initialSearchTermSync, syncSearchTermWithUrl } from "@/lib/search-term-sync";

describe("syncSearchTermWithUrl", () => {
  it("keeps newer typing when the URL catches up with the box's own write", () => {
    const typing = { typedTerm: "lates", writtenTerm: "late", seenTerm: undefined };

    expect(syncSearchTermWithUrl(typing, "late")).toEqual({
      sync: { typedTerm: "lates", writtenTerm: "late", seenTerm: "late" },
      changedElsewhere: false,
    });
  });

  it("refills the box and reports the change when the URL term changes elsewhere", () => {
    const typing = { typedTerm: "lates", writtenTerm: "late", seenTerm: "late" };

    expect(syncSearchTermWithUrl(typing, undefined)).toEqual({
      sync: initialSearchTermSync(undefined),
      changedElsewhere: true,
    });
  });

  it("does nothing while the URL term is unchanged", () => {
    const sync = initialSearchTermSync("late");

    expect(syncSearchTermWithUrl(sync, "late")).toEqual({ sync, changedElsewhere: false });
  });
});
