import { classifyHost } from "@better-auth/core/utils/host";

const IPV6_2001_23_SECOND_HEXTET_MASK = 0xfe00;

function isRefusedSpecialPurposeIpv6Canonical(canonical: string): boolean {
  const [firstHextet = "", secondHextet = ""] = canonical.split(":");

  return (
    Number.parseInt(firstHextet, 16) === 0x2001 &&
    (Number.parseInt(secondHextet, 16) & IPV6_2001_23_SECOND_HEXTET_MASK) === 0
  );
}

/** Return `true` if `address` is non-public or falls in the special-purpose `2001:0000::/23` IPv6 block. */
export function isRefusedProtectedFetchAddress(address: string): boolean {
  const classified = classifyHost(address);

  if (classified.kind !== "public") return true;

  return (
    classified.literal === "ipv6" && isRefusedSpecialPurposeIpv6Canonical(classified.canonical)
  );
}

/** Return `true` if any address in `addresses` is refused by `isRefusedProtectedFetchAddress`. */
export function containsRefusedProtectedFetchAddress(addresses: readonly string[]): boolean {
  for (const address of addresses) {
    if (isRefusedProtectedFetchAddress(address)) return true;
  }

  return false;
}
