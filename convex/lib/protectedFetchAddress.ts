import { classifyHost } from "@better-auth/core/utils/host";

const IPV6_2001_23_SECOND_HEXTET_MASK = 0xfe00;

function isRefusedSpecialPurposeIpv6Canonical(canonical: string): boolean {
  const [firstHextet = "", secondHextet = ""] = canonical.split(":");

  return (
    Number.parseInt(firstHextet, 16) === 0x2001 &&
    (Number.parseInt(secondHextet, 16) & IPV6_2001_23_SECOND_HEXTET_MASK) === 0
  );
}

export function isRefusedProtectedFetchAddress(address: string): boolean {
  const classified = classifyHost(address);

  if (classified.kind !== "public") return true;

  return (
    classified.literal === "ipv6" && isRefusedSpecialPurposeIpv6Canonical(classified.canonical)
  );
}

export function containsRefusedProtectedFetchAddress(addresses: readonly string[]): boolean {
  for (const address of addresses) {
    if (isRefusedProtectedFetchAddress(address)) return true;
  }

  return false;
}
