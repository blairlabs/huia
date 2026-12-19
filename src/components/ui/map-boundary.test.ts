import { GPUInitializationError } from "maplibre-gl";
import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import { initializeMap } from "@/components/ui/map-boundary";
import { shouldNeverHappen } from "@/shared/defects";

test("returns the created map", () => {
  const map = { name: "map" };

  expect(Result.getOrThrow(initializeMap(() => map))).toBe(map);
});

test("reports MapLibre's GPUInitializationError as WebGlUnavailable", () => {
  const cause = new GPUInitializationError({}, null);

  const failure = Result.match(
    initializeMap(() => {
      throw cause;
    }),
    {
      onSuccess: () => shouldNeverHappen("Expected a failure result"),
      onFailure: (error) => error,
    },
  );

  expect(failure._tag).toBe("MapBoundaryError");
  expect(failure).toMatchObject({
    operation: "initializeMap",
    reason: "WebGlUnavailable",
    cause,
  });
});

test("lets an unrelated error that mentions WebGL propagate as a defect", () => {
  expect(() =>
    initializeMap(() => {
      throw new Error("Failed to compile WebGL shader");
    }),
  ).toThrow("Failed to compile WebGL shader");
});
