import { expect, test } from "vite-plus/test";
import { computeUniforms, personAvatarSeed } from "@/lib/avatar-fallback";

const user = { _id: "j5793f7d8s2ka", name: "Ana Rangi", email: "ana@example.com" };
const auditRow = { actorId: user._id, actorName: user.name };

test("a person's avatar fallback is seeded from their user id", () => {
  expect(personAvatarSeed(user)).toBe(user._id);
});

test("a stored audit actor and a live user document draw the same fallback", () => {
  expect(computeUniforms(personAvatarSeed(user))).toEqual(computeUniforms(auditRow.actorId));
});

test("seeding a fallback from an email or a name draws a different avatar", () => {
  const seeded = computeUniforms(personAvatarSeed(user));

  expect(seeded).not.toEqual(computeUniforms(user.email));
  expect(seeded).not.toEqual(computeUniforms(user.name));
});
