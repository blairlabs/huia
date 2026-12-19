import { createHash, timingSafeEqual } from "node:crypto";
import { Data, Result } from "effect";
import { PROXY_SECRET_HEADER } from "@/shared/auth";
import { shouldNeverHappen } from "@/shared/defects";

interface Address {
  bytes: number[];
  text: string;
}

interface Range {
  bytes: number[];
  prefix: number;
}

const IPV4_PATTERN = /^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/;
const IPV6_GROUP_PATTERN = /^[\da-f]{1,4}$/i;
const PREFIX_PATTERN = /^\d{1,3}$/;

const PRIVATE_NETWORKS = [
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "127.0.0.0/8",
  "::1/128",
  "fc00::/7",
];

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

/** Expected failure when a CIDR network range is malformed. */
export class IpRangeError extends Data.TaggedError("IpRangeError")<{
  readonly operation: "parseRange";
  readonly reason: "InvalidAddress" | "InvalidPrefix" | "PrefixOutOfRange";
  readonly range: string;
  readonly message: string;
}> {}

/**
 * Parses a CIDR network range (`address/prefix`).
 *
 * @returns The range, or fails with `IpRangeError` when the address is invalid, the prefix is not a
 * number, or the prefix is longer than the address family allows.
 */
export function parseRange(value: string): Result.Result<Range, IpRangeError> {
  const [network = "", prefixText = ""] = value.split("/");
  const address = parseIp(network);

  if (!address) return rangeFailure(value, "InvalidAddress");

  if (!PREFIX_PATTERN.test(prefixText)) return rangeFailure(value, "InvalidPrefix");

  const prefix = Number(prefixText);

  if (prefix > address.bytes.length * 8) return rangeFailure(value, "PrefixOutOfRange");

  return Result.succeed({ bytes: address.bytes, prefix });
}

function rangeFailure(
  range: string,
  reason: IpRangeError["reason"],
): Result.Result<never, IpRangeError> {
  return Result.fail(
    new IpRangeError({
      operation: "parseRange",
      reason,
      range,
      message: `Invalid IP range ${range}. Use an address and prefix length such as 10.0.0.0/8.`,
    }),
  );
}

function builtinRange(value: string): Range {
  const parsed = parseRange(value);

  return Result.isSuccess(parsed) ? parsed.success : shouldNeverHappen("Invalid built-in IP range");
}

/** Reports whether `address` falls inside the CIDR `range` for matching address families. */
export function inRange(address: Address, range: Range): boolean {
  if (address.bytes.length !== range.bytes.length) return false;

  for (let bit = 0; bit < range.prefix; bit += 8) {
    const mask = (0xff << (8 - Math.min(8, range.prefix - bit))) & 0xff;
    const index = bit / 8;

    if (((address.bytes[index] ?? 0) & mask) !== ((range.bytes[index] ?? 0) & mask)) return false;
  }

  return true;
}

const PRIVATE_RANGES = PRIVATE_NETWORKS.map(builtinRange);
const CLOUD_RUN_FRONT_END = builtinRange("169.254.0.0/16");
const FORWARDING_PEER_RANGES = [...PRIVATE_RANGES, CLOUD_RUN_FRONT_END];

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function inAnyRange(address: Address, ranges: Range[]): boolean {
  return ranges.some((range) => inRange(address, range));
}

function sha256(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function carriesProxySecret(request: Request, proxySecret: string | undefined): boolean {
  const presented = request.headers.get(PROXY_SECRET_HEADER);

  if (!proxySecret || presented === null) return false;

  return timingSafeEqual(sha256(presented), sha256(proxySecret));
}

function deliveringAddress(request: Request, peer: Address): Address | null {
  const forwarded = request.headers.get("x-forwarded-for");

  if (forwarded === null || !inAnyRange(peer, FORWARDING_PEER_RANGES)) return peer;

  return parseIp(forwarded.split(",").at(-1) ?? "");
}

/** Resolves the client IP from `peerAddress`, trusted private/Cloud Run `x-forwarded-for`, and `cf-connecting-ip` when private or authenticated by `proxySecret`, falling back to `127.0.0.1` on loopback URLs or `null`. */
export function clientIp(
  request: Request,
  peerAddress: string | undefined,
  proxySecret: string | undefined,
): string | null {
  const peer = parseIp(peerAddress ?? "");

  if (!peer) return LOOPBACK_HOSTS.has(new URL(request.url).hostname) ? "127.0.0.1" : null;

  const delivering = deliveringAddress(request, peer);

  if (!delivering) return null;

  if (!inAnyRange(delivering, PRIVATE_RANGES) && !carriesProxySecret(request, proxySecret)) {
    return delivering.text;
  }

  return parseIp(request.headers.get("cf-connecting-ip") ?? "")?.text ?? delivering.text;
}
