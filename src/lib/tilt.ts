export type Tilt = {
  rotateX: number;
  rotateY: number;
  spotX: number;
  spotY: number;
};

export function tiltFromPointer(
  pointer: { x: number; y: number },
  rect: { left: number; top: number; width: number; height: number },
  limitDeg: number,
): Tilt {
  const px = clampUnit((pointer.x - rect.left) / rect.width);
  const py = clampUnit((pointer.y - rect.top) / rect.height);

  return {
    rotateX: (0.5 - py) * 2 * limitDeg,
    rotateY: (px - 0.5) * 2 * limitDeg,
    spotX: px * 100,
    spotY: py * 100,
  };
}

function clampUnit(value: number): number {
  return Math.min(1, Math.max(0, value));
}
