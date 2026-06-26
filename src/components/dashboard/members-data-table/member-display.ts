import type { Member } from "./types";

export function getMemberDisplayName(member: Member): string {
  const { user } = member;
  if (!user) return "Unknown";

  const name = [user.firstName, user.lastName].filter(Boolean).join(" ");
  return name || user.email || "Unknown";
}
