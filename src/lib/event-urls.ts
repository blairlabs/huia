import { env } from "@/lib/env";

/** Builds the absolute Event preview URL for `eventSlug` with the encoded `previewToken` as its `token` query parameter. */
export function eventPreviewUrl(eventSlug: string, previewToken: string): string {
  return `${env.VITE_APP_URL}/events/${encodeURIComponent(eventSlug)}/preview?token=${encodeURIComponent(previewToken)}`;
}
