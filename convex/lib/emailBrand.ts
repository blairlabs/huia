import { v, type Infer } from "convex/values";
import type { Doc } from "@/convex/_generated/dataModel";
import type { QueryCtx } from "@/convex/_generated/server";

export const emailBrandValidator = v.object({
  name: v.string(),
  accentColor: v.optional(v.union(v.string(), v.null())),
  iconUrl: v.optional(v.union(v.string(), v.null())),
  logoUrl: v.optional(v.union(v.string(), v.null())),
});

export type EmailBrand = Infer<typeof emailBrandValidator>;

export async function emailBrandFor(ctx: QueryCtx, org: Doc<"organizations">): Promise<EmailBrand> {
  const [iconUrl, logoUrl] = await Promise.all([
    org.iconStorageId ? ctx.storage.getUrl(org.iconStorageId) : Promise.resolve(null),
    org.logoStorageId ? ctx.storage.getUrl(org.logoStorageId) : Promise.resolve(null),
  ]);

  return {
    name: org.name,
    accentColor: org.accentColor,
    iconUrl,
    logoUrl,
  };
}
