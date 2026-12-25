/**
 * Compare a caller-supplied secret to a stored one without returning at the first mismatch.
 *
 * Returns `true` only when `entered` and `stored` are identical. It visits every position up to
 * the longer length and folds the differences together with XOR and OR, so the work done does not
 * depend on where the strings first differ; only the lengths affect it. This is best effort:
 * JavaScript and its JIT give no hard constant-time guarantee.
 */
export function constantTimeStringEqual(entered: string, stored: string): boolean {
  const length = Math.max(entered.length, stored.length);
  let difference = entered.length ^ stored.length;

  for (let index = 0; index < length; index += 1) {
    const enteredUnit = index < entered.length ? entered.charCodeAt(index) : 0;
    const storedUnit = index < stored.length ? stored.charCodeAt(index) : 0;

    difference |= enteredUnit ^ storedUnit;
  }

  return difference === 0;
}
