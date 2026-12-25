import { expect, test } from "vite-plus/test";
import { computeUniforms, personAvatarSeed } from "@/lib/avatar-fallback";

const user = { _id: "j5793f7d8s2ka", name: "Ana Rangi", email: "ana@example.com" };

test("a person's avatar fallback is seeded from their user id", () => {
  expect(personAvatarSeed(user)).toBe(user._id);
});

test("seeding a fallback from an email or a name draws a different avatar", () => {
  const seeded = computeUniforms(personAvatarSeed(user));

  expect(seeded).not.toEqual(computeUniforms(user.email));
  expect(seeded).not.toEqual(computeUniforms(user.name));
});
