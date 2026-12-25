interface Address {
  bytes: number[];
  text: string;
}

const IPV4_PATTERN = /^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/;
const IPV6_GROUP_PATTERN = /^[\da-f]{1,4}$/i;

function parseIpv4(text: string): number[] | null {
  if (!IPV4_PATTERN.test(text)) return null;

  const octets = text.split(".").map(Number);

  return octets.every((octet) => octet <= 255) ? octets : null;
}

function parseIpv6Groups(text: string): number[] | null {
  if (text === "") return [];

  const groups = text.split(":");

  if (!groups.every((group) => IPV6_GROUP_PATTERN.test(group))) return null;

  return groups.flatMap((group) => {
    const value = Number.parseInt(group, 16);

    return [value >> 8, value & 255];
  });
}

function parseIpv6(text: string): number[] | null {
  const lastColon = text.lastIndexOf(":");
  const tail = parseIpv4(text.slice(lastColon + 1));
  const hexPart = tail ? `${text.slice(0, lastColon)}:0:0` : text;
  const halves = hexPart.split("::");

  if (halves.length > 2) return null;

  const head = parseIpv6Groups(halves[0] ?? "");
  const rest = halves.length === 2 ? parseIpv6Groups(halves[1] ?? "") : [];

  if (!head || !rest) return null;

  const missing = 16 - head.length - rest.length;

  if (halves.length === 2 ? missing < 2 : missing !== 0) return null;

  const bytes = [...head, ...Array.from({ length: missing }, () => 0), ...rest];

  if (tail) bytes.splice(12, 4, ...tail);

  return bytes;
}

const IPV4_MAPPED_PREFIX = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255];

/** Parses and normalises an IPv4 or IPv6 address (unwrapping IPv4-mapped IPv6 addresses), returning `null` if invalid. */
export function parseIp(value: string): Address | null {
  const text = value.trim().toLowerCase();
  const ipv4 = parseIpv4(text);

  if (ipv4) return { bytes: ipv4, text };

  const ipv6 = text.includes(":") ? parseIpv6(text) : null;

  if (!ipv6) return null;

  if (IPV4_MAPPED_PREFIX.every((byte, index) => ipv6[index] === byte)) {
    const mapped = ipv6.slice(12);

    return { bytes: mapped, text: mapped.join(".") };
  }

  return { bytes: ipv6, text };
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Resolves the visitor's address from `peerAddress`, the one the web server saw: Cloudflare's
 * `cf-connecting-ip` on the Worker, which Cloudflare sets itself, and the socket's in development.
 * It believes no header on `request`.
 *
 * @returns The address, `127.0.0.1` for a loopback URL without one, or `null`.
 */
export function clientIp(request: Request, peerAddress: string | undefined): string | null {
  const peer = parseIp(peerAddress ?? "");

  if (peer) return peer.text;

  return LOOPBACK_HOSTS.has(new URL(request.url).hostname) ? "127.0.0.1" : null;
}
