/** Provider key shared by the sign-in screen and Better Auth's OIDC configuration. */
export const OIDC_PROVIDER_ID = "oidc";

/** Minimum password length in characters for Better Auth and the Admin setup prompt. */
export const MIN_PASSWORD_LENGTH = 12;

/** Maximum password length in characters for Better Auth and the Admin setup prompt. */
export const MAX_PASSWORD_LENGTH = 128;

/** Minimum character count for the Better Auth and auth proxy secrets on non-local deployments. */
export const MIN_AUTH_SECRET_LENGTH = 32;

/** Base header name for the client IP sent from the app to the backend. */
export const CLIENT_IP_HEADER = "x-huia-client-ip";

/** Incoming proxy header whose matching secret allows trusting Cloudflare's client IP on a public delivery path. */
export const PROXY_SECRET_HEADER = "x-huia-proxy-secret";

/** IPv6 prefix length in bits used to group clients for sign-in and Verification code rate limits. */
export const CLIENT_IPV6_SUBNET = 48;

const HEADER_NAME_TOKEN = /^[\w!#$%&'*+.^`|~-]+$/u;

/** Checks that `value` can be part of an HTTP header name, as the auth proxy secret must be. */
export function isHeaderNameToken(value: string): boolean {
  return HEADER_NAME_TOKEN.test(value);
}

/** Returns the app-to-backend client IP header name, suffixed with the proxy secret when non-empty. */
export function clientIpHeaderName(proxySecret: string | undefined): string {
  return proxySecret ? `${CLIENT_IP_HEADER}-${proxySecret}` : CLIENT_IP_HEADER;
}
