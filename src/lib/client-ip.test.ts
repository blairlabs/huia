import { Result } from "effect";
import { expect, test } from "vite-plus/test";
import { clientIp, inRange, parseIp, parseRange } from "@/lib/client-ip";
import { shouldNeverHappen } from "@/shared/defects";

const CLOUDFLARE_EDGE = "172.70.12.34";
const CLOUDFLARE_EDGE_V6 = "2a06:98c1:3120::7";
const CLOUD_RUN_FRONT_END = "169.254.169.126";
const VISITOR = "198.51.100.7";
const VISITOR_V6 = "2001:db8:85a3::8a2e:370:7334";
const FORGED = "203.0.113.9";
const SECRET = "s3cret-s3cret-s3cret-s3cret-s3cret";
const FROM_PROXY = { "x-huia-proxy-secret": SECRET };

function request(headers: Record<string, string>, url = "http://huia:3000/api/auth/sign-in/email") {
  return new Request(url, { headers });
}

test("Cloud Run behind Huia's Worker counts the visitor the Worker names with the proxy secret", () => {
  const behindWorker = request({
    ...FROM_PROXY,
    "cf-connecting-ip": VISITOR,
    "x-forwarded-for": `${VISITOR}, ${CLOUDFLARE_EDGE}`,
  });

  const behindWorkerV6 = request({
    ...FROM_PROXY,
    "cf-connecting-ip": VISITOR_V6,
    "x-forwarded-for": `${VISITOR_V6}, ${CLOUDFLARE_EDGE_V6}`,
  });

  expect(clientIp(behindWorker, CLOUD_RUN_FRONT_END, SECRET)).toBe(VISITOR);
  expect(clientIp(behindWorkerV6, CLOUD_RUN_FRONT_END, SECRET)).toBe(VISITOR_V6);
});

test("another Cloudflare customer's Worker cannot choose the address without the proxy secret", () => {
  const forged = { "cf-connecting-ip": FORGED, "x-forwarded-for": CLOUDFLARE_EDGE_V6 };

  expect(clientIp(request(forged), CLOUD_RUN_FRONT_END, SECRET)).toBe(CLOUDFLARE_EDGE_V6);
  expect(
    clientIp(request({ ...forged, "x-huia-proxy-secret": "guess" }), CLOUD_RUN_FRONT_END, SECRET),
  ).toBe(CLOUDFLARE_EDGE_V6);
  expect(
    clientIp(
      request({ ...forged, "x-huia-proxy-secret": `${SECRET}x` }),
      CLOUD_RUN_FRONT_END,
      SECRET,
    ),
  ).toBe(CLOUDFLARE_EDGE_V6);
  expect(
    clientIp(request({ ...forged, "x-huia-proxy-secret": "" }), CLOUD_RUN_FRONT_END, SECRET),
  ).toBe(CLOUDFLARE_EDGE_V6);
});

test("Cloudflare proxying straight to Huia counts its edge unless the request carries the proxy secret", () => {
  const viaEdge = request({ "cf-connecting-ip": VISITOR });
  const viaEdgeV6 = request({ "cf-connecting-ip": VISITOR_V6 });

  expect(clientIp(viaEdge, CLOUDFLARE_EDGE, SECRET)).toBe(CLOUDFLARE_EDGE);
  expect(clientIp(viaEdgeV6, CLOUDFLARE_EDGE_V6, SECRET)).toBe(CLOUDFLARE_EDGE_V6);
  expect(
    clientIp(request({ ...FROM_PROXY, "cf-connecting-ip": VISITOR }), CLOUDFLARE_EDGE, SECRET),
  ).toBe(VISITOR);
});

test("a server with no proxy secret configured never believes the Worker's address", () => {
  const fromWorker = request({
    ...FROM_PROXY,
    "cf-connecting-ip": FORGED,
    "x-forwarded-for": CLOUDFLARE_EDGE,
  });

  expect(clientIp(fromWorker, CLOUD_RUN_FRONT_END, undefined)).toBe(CLOUDFLARE_EDGE);
  expect(clientIp(fromWorker, CLOUD_RUN_FRONT_END, "")).toBe(CLOUDFLARE_EDGE);
});

test("a direct run.app request with forged headers counts the hop Cloud Run appended", () => {
  const forged = request({
    "cf-connecting-ip": FORGED,
    "x-forwarded-for": `${FORGED}, ${CLOUDFLARE_EDGE}, ${VISITOR}`,
  });

  const forgedV6 = request({
    "cf-connecting-ip": FORGED,
    "x-forwarded-for": `${FORGED}, ${CLOUDFLARE_EDGE_V6}, ${VISITOR_V6}`,
  });

  expect(clientIp(forged, CLOUD_RUN_FRONT_END, SECRET)).toBe(VISITOR);
  expect(clientIp(forgedV6, CLOUD_RUN_FRONT_END, SECRET)).toBe(VISITOR_V6);
});

test("a VPS behind Caddy counts the address Caddy forwarded", () => {
  expect(clientIp(request({ "x-forwarded-for": VISITOR }), "172.18.0.3", SECRET)).toBe(VISITOR);
  expect(clientIp(request({ "x-forwarded-for": VISITOR_V6 }), "fd00:18::3", SECRET)).toBe(
    VISITOR_V6,
  );
});

test("a VPS behind a Cloudflare tunnel counts the visitor Cloudflare names", () => {
  const tunnel = request({ "cf-connecting-ip": VISITOR });
  const tunnelV6 = request({ "cf-connecting-ip": VISITOR_V6 });

  expect(clientIp(tunnel, "172.18.0.4", SECRET)).toBe(VISITOR);
  expect(clientIp(tunnel, "::ffff:172.18.0.4", SECRET)).toBe(VISITOR);
  expect(clientIp(tunnelV6, "fd00:18::4", SECRET)).toBe(VISITOR_V6);
});

test("a server with no proxy ignores forged forwarding headers", () => {
  const forged = request({ "cf-connecting-ip": FORGED, "x-forwarded-for": `${FORGED}, 10.0.0.1` });

  expect(clientIp(forged, VISITOR, SECRET)).toBe(VISITOR);
  expect(clientIp(forged, VISITOR_V6, SECRET)).toBe(VISITOR_V6);
  expect(clientIp(forged, `::ffff:${VISITOR}`, SECRET)).toBe(VISITOR);
});

test("a browser on the dev server is counted as loopback", () => {
  expect(clientIp(request({}), "127.0.0.1", SECRET)).toBe("127.0.0.1");
  expect(clientIp(request({}), "::1", SECRET)).toBe("::1");
  expect(
    clientIp(request({}, "http://localhost:3000/api/auth/get-session"), undefined, SECRET),
  ).toBe("127.0.0.1");
});

test("an unknown socket address trusts no forwarding header", () => {
  const forged = request({ "cf-connecting-ip": FORGED, "x-forwarded-for": FORGED });

  expect(clientIp(forged, undefined, SECRET)).toBeNull();
  expect(clientIp(forged, "not-an-ip", SECRET)).toBeNull();
});

test("a malformed address never passes through", () => {
  const malformedHop = request({ "x-forwarded-for": `${VISITOR}, 300.1.1.1` });

  const malformedVisitor = request({
    ...FROM_PROXY,
    "cf-connecting-ip": "<script>",
    "x-forwarded-for": "",
  });

  const listVisitor = request({
    ...FROM_PROXY,
    "cf-connecting-ip": `${FORGED}, ${VISITOR}`,
    "x-forwarded-for": CLOUDFLARE_EDGE,
  });

  const portVisitor = request({
    ...FROM_PROXY,
    "cf-connecting-ip": `${FORGED}:443`,
    "x-forwarded-for": CLOUDFLARE_EDGE,
  });

  expect(clientIp(malformedHop, "10.0.0.2", SECRET)).toBeNull();
  expect(clientIp(request({ "x-forwarded-for": "" }), "10.0.0.2", SECRET)).toBeNull();
  expect(clientIp(malformedVisitor, CLOUDFLARE_EDGE, SECRET)).toBe(CLOUDFLARE_EDGE);
  expect(clientIp(listVisitor, CLOUD_RUN_FRONT_END, SECRET)).toBe(CLOUDFLARE_EDGE);
  expect(clientIp(portVisitor, CLOUD_RUN_FRONT_END, SECRET)).toBe(CLOUDFLARE_EDGE);
  expect(clientIp(request({ "cf-connecting-ip": "1::2::3" }), "10.0.0.2", SECRET)).toBe("10.0.0.2");
});

test("only well-formed IPv4 and IPv6 addresses parse", () => {
  for (const valid of [
    "0.0.0.0",
    "255.255.255.255",
    "::",
    "::1",
    "2001:DB8::1",
    "1:2:3:4:5:6:7:8",
  ]) {
    expect(parseIp(valid)).not.toBeNull();
  }

  for (const invalid of [
    "",
    "256.0.0.1",
    "1.2.3",
    "01.2.3.4",
    "1.2.3.4.5",
    "1:2:3:4:5:6:7:8:9",
    "1::2::3",
    "12345::",
    "fe80::1%eth0",
    "::ffff:1.2.3.256",
    "unknown",
  ]) {
    expect(parseIp(invalid)).toBeNull();
  }

  expect(parseIp(" ::FFFF:192.0.2.1 ")?.text).toBe("192.0.2.1");
  expect(parseIp("::ffff:c000:201")?.text).toBe("192.0.2.1");
});

test("an address matches a range only inside its prefix and family", () => {
  const range = Result.getOrThrow(parseRange("162.158.0.0/15"));

  function matches(value: string) {
    const address = parseIp(value);

    return address !== null && inRange(address, range);
  }

  expect(matches("162.158.0.0")).toBe(true);
  expect(matches("162.159.255.255")).toBe(true);
  expect(matches("162.160.0.0")).toBe(false);
  expect(matches("::ffff:162.158.1.1")).toBe(true);
  expect(matches("2606:4700::1")).toBe(false);
  expect(
    inRange(
      parseIp("2a06:98c7:ffff::1") ?? { bytes: [], text: "" },
      Result.getOrThrow(parseRange("2a06:98c0::/29")),
    ),
  ).toBe(true);
  expect(
    inRange(
      parseIp("2a06:98c8::1") ?? { bytes: [], text: "" },
      Result.getOrThrow(parseRange("2a06:98c0::/29")),
    ),
  ).toBe(false);
});

function rangeFailureOf(value: string) {
  return Result.match(parseRange(value), {
    onSuccess: () => shouldNeverHappen("Expected a failure result"),
    onFailure: (failure) => failure,
  });
}

test("a malformed CIDR range comes back as a classified failure naming the range", () => {
  expect(rangeFailureOf("10.0.0.0/33")._tag).toBe("IpRangeError");
  expect(rangeFailureOf("10.0.0.0/33")).toMatchObject({
    operation: "parseRange",
    reason: "PrefixOutOfRange",
    range: "10.0.0.0/33",
  });
  expect(rangeFailureOf("10.0.0.0").reason).toBe("InvalidPrefix");
  expect(rangeFailureOf("10.0.0.0/abc").reason).toBe("InvalidPrefix");
  expect(rangeFailureOf("not-an-ip/8").reason).toBe("InvalidAddress");
});
