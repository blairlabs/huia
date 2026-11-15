import { describe, expect, it } from "vite-plus/test";
import { tiltFromPointer } from "@/lib/tilt";

const rect = { left: 100, top: 200, width: 400, height: 600 };

describe("tiltFromPointer", () => {
  it("leaves the card flat with the pointer at its centre", () => {
    expect(tiltFromPointer({ x: 300, y: 500 }, rect, 8)).toEqual({
      rotateX: 0,
      rotateY: 0,
      spotX: 50,
      spotY: 50,
    });
  });

  it("presses the corner under the pointer away from the viewer", () => {
    const topRight = tiltFromPointer({ x: 500, y: 200 }, rect, 8);

    expect(topRight.rotateX).toBe(-8);
    expect(topRight.rotateY).toBe(-8);
  });

  it("never tilts past the limit when the pointer overshoots the card", () => {
    const outside = tiltFromPointer({ x: 2000, y: -500 }, rect, 8);

    expect(outside).toEqual({ rotateX: -8, rotateY: -8, spotX: 100, spotY: 0 });
  });
});
