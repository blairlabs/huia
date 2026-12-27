/// <reference types="node" />
import { createHash } from "node:crypto";
import { shouldNeverHappen } from "../../shared/defects.ts";

/** Seeded choices. Two streams made from the same seed and name give the same choices, whatever else runs at the time. */
export type Random = {
  /** Number from 0 up to, but not including, 1. */
  readonly next: () => number;
  /** Whole number from `min` to `max`, both included. */
  readonly int: (min: number, max: number) => number;
  /** `true` about `share` of the time, where `share` is from 0 to 1. */
  readonly chance: (share: number) => boolean;
  readonly pick: <A>(items: readonly A[]) => A;
  readonly shuffle: <A>(items: readonly A[]) => A[];
};

/** Makes the stream of choices for `name`, such as one virtual person, from the run's seed. */
export function randomFor(seed: string, name: string): Random {
  let state = createHash("sha256").update(`${seed}/${name}`).digest().readUInt32LE(0);

  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);

    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };

  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));

  return {
    next,
    int,
    chance: (share) => next() < share,
    pick: (items) =>
      items[int(0, items.length - 1)] ?? shouldNeverHappen("Cannot pick from an empty list"),
    shuffle: (items) => {
      const shuffled = [...items];

      for (let index = shuffled.length - 1; index > 0; index -= 1) {
        const other = int(0, index);
        const [a, b] = [shuffled[index], shuffled[other]];

        if (a !== undefined && b !== undefined) [shuffled[index], shuffled[other]] = [b, a];
      }

      return shuffled;
    },
  };
}
