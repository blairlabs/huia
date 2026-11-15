import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { absoluteAppUrl, publicPageHead, type PageHead } from "@/lib/seo";
import { PUBLIC_EVENT_EXCERPT_MAX_CHARS } from "@/shared/limits";
import { richTextExcerpt } from "@/shared/rich-text-plain-text";

type PublicOrg = NonNullable<FunctionReturnType<typeof api.organizations.getPublicPage>>["org"];

export function organisationPageHead(appUrl: string, org: PublicOrg): PageHead {
  const description = richTextExcerpt(org.publicDescription, PUBLIC_EVENT_EXCERPT_MAX_CHARS);
  const logoUrl = org.logoUrl ?? org.iconUrl;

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
      sameAs: org.links.length > 0 ? org.links.map((link) => link.url) : undefined,
    },
  });
}
