import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { absoluteAppUrl, publicPageHead } from "@/lib/seo";
import type { PageHead } from "@/lib/seo";
import { PUBLIC_EVENT_EXCERPT_MAX_CHARS } from "@/shared/limits";
import { richTextExcerpt } from "@/shared/rich-text-plain-text";

type PublicOrg = NonNullable<FunctionReturnType<typeof api.organizations.getPublicPage>>["org"];

/** Builds the Organisation page's metadata and Organization JSON-LD from its public profile, using the logo or icon and non-email links. */
export function organizationPageHead(appUrl: string, org: PublicOrg): PageHead {
  const description = richTextExcerpt(org.publicDescription, PUBLIC_EVENT_EXCERPT_MAX_CHARS);
  const logoUrl = org.logoUrl ?? org.iconUrl;
  const urls = org.links.filter((link) => link.platform !== "email").map((link) => link.url);

  return publicPageHead(appUrl, {
    title: org.name,
    siteName: org.name,
    description,
    path: "/",
    imageUrl: null,
    jsonLd: {
      "@type": "Organization",
      name: org.name,
      url: absoluteAppUrl(appUrl, "/"),
      logo: logoUrl ?? undefined,
      description: description || undefined,
      sameAs: urls.length > 0 ? urls : undefined,
    },
  });
}
