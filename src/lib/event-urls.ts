import { env } from "@/lib/env";

export function eventPreviewUrl(eventSlug: string, previewToken: string): string {
  return `${env.VITE_APP_URL}/events/${encodeURIComponent(eventSlug)}/preview?token=${encodeURIComponent(previewToken)}`;
}
