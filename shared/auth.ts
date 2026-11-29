export const OIDC_PROVIDER_ID = "oidc";

export const MIN_PASSWORD_LENGTH = 12;

export const MAX_PASSWORD_LENGTH = 128;

export const MIN_AUTH_SECRET_LENGTH = 32;

export const CLIENT_IP_HEADER = "x-huia-client-ip";

export const PROXY_SECRET_HEADER = "x-huia-proxy-secret";

export const CLIENT_IPV6_SUBNET = 48;

export function clientIpHeaderName(proxySecret: string | undefined): string {
  return proxySecret ? `${CLIENT_IP_HEADER}-${proxySecret}` : CLIENT_IP_HEADER;
}
