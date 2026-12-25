import { expect, test } from "vite-plus/test";
import { clientIp, parseIp } from "@/lib/client-ip";

const VISITOR = "198.51.100.7";
const VISITOR_V6 = "2001:db8:85a3::8a2e:370:7334";
const FORGED = "203.0.113.9";

function request(headers: Record<string, string>, url = "http://huia:3000/api/auth/sign-in/email") {
  return new Request(url, { headers });
}

test("the visitor is the address the web server saw, whatever the request claims", () => {
  const forged = request({
    "cf-connecting-ip": FORGED,
    "x-forwarded-for": `${FORGED}, 10.0.0.1`,
    "x-huia-proxy-secret": "s3cret-s3cret-s3cret-s3cret-s3cret",
  });

  expect(clientIp(forged, VISITOR)).toBe(VISITOR);
  expect(clientIp(forged, VISITOR_V6)).toBe(VISITOR_V6);
  expect(clientIp(forged, `::ffff:${VISITOR}`)).toBe(VISITOR);
  expect(clientIp(forged, "10.0.0.2")).toBe("10.0.0.2");
});

test("a browser on the dev server is counted as loopback", () => {
  expect(clientIp(request({}), "127.0.0.1")).toBe("127.0.0.1");
  expect(clientIp(request({}), "::1")).toBe("::1");
  expect(clientIp(request({}, "http://localhost:3000/api/auth/get-session"), undefined)).toBe(
    "127.0.0.1",
  );
});

test("an unknown address trusts no forwarding header", () => {
  const forged = request({ "cf-connecting-ip": FORGED, "x-forwarded-for": FORGED });

  expect(clientIp(forged, undefined)).toBeNull();
  expect(clientIp(forged, "not-an-ip")).toBeNull();
});

test("a malformed address never passes through", () => {
  for (const malformed of ["<script>", `${FORGED}, ${VISITOR}`, `${FORGED}:443`, "1::2::3", ""]) {
    expect(clientIp(request({}), malformed)).toBeNull();
  }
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
