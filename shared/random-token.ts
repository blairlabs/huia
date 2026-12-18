/** Encodes raw bytes as URL-safe Base64 without padding. */
export function base64url(bytes: Uint8Array): string {
  let binary = "";

  for (const byte of bytes) binary += String.fromCharCode(byte);

  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

/** Generates an unpadded URL-safe token whose requested length counts random bytes before encoding. */
export function randomToken(byteLength = 24): string {
  return base64url(crypto.getRandomValues(new Uint8Array(byteLength)));
}
