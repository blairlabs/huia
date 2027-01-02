import { expect, test } from "vite-plus/test";
import { generateTotp } from "@/convex/lib/totp";

test("generateTotp matches the RFC 6238 SHA-1 test vectors", async () => {
  const vectors: [seconds: number, code: string][] = [
    [59, "94287082"],
    [1_111_111_109, "07081804"],
    [1_111_111_111, "14050471"],
    [1_234_567_890, "89005924"],
    [2_000_000_000, "69279037"],
    [20_000_000_000, "65353130"],
  ];

  for (const [seconds, code] of vectors) {
    await expect(generateTotp("12345678901234567890", seconds * 1000)).resolves.toBe(code);
  }
});
