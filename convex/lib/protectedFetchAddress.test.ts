import { expect, test } from "vite-plus/test";
import {
  containsRefusedProtectedFetchAddress,
  isRefusedProtectedFetchAddress,
} from "@/convex/lib/protectedFetchAddress";

test("the protected fetch address policy refuses every 2001::/23 special-purpose block", () => {
  for (const address of [
    "2001:1::1",
    "2001:1ff:ffff:ffff:ffff:ffff:ffff:ffff",
    "2001:10::1",
    "2001:1f:ffff:ffff:ffff:ffff:ffff:ffff",
    "2001:20::1",
    "2001:2f:ffff:ffff:ffff:ffff:ffff:ffff",
    "[2001:10::1]",
    "[2001:20::1]:443",
  ]) {
    expect(isRefusedProtectedFetchAddress(address)).toBe(true);
  }
});

test("the protected fetch address policy keeps public addresses outside 2001::/23 allowed", () => {
  for (const address of [
    "2001:200::1",
    "2001:4860:4860::8888",
    "2606:4700:4700::1111",
    "1.1.1.1",
    "cdn.example.com",
  ]) {
    expect(isRefusedProtectedFetchAddress(address)).toBe(false);
  }
});

test("the protected fetch address policy keeps the existing special-purpose refusals", () => {
  for (const address of ["::1", "10.0.0.1", "169.254.169.254", "2001:db8::1", "fe80::1"]) {
    expect(isRefusedProtectedFetchAddress(address)).toBe(true);
  }
});

test("the protected fetch address policy refuses a mixed DNS answer set when any answer is refused", () => {
  expect(
    containsRefusedProtectedFetchAddress(["2606:4700:4700::1111", "2001:20::1", "1.1.1.1"]),
  ).toBe(true);
  expect(
    containsRefusedProtectedFetchAddress(["2606:4700:4700::1111", "2001:4860:4860::8888"]),
  ).toBe(false);
});
