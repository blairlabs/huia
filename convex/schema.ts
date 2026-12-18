import { defineSchema } from "convex/server";
import { auditLogTables } from "@/convex/tables/auditLog";
import { badgeTables } from "@/convex/tables/badges";
import { checkoutTables } from "@/convex/tables/checkouts";
import { communicationTables } from "@/convex/tables/communications";
import { devTables } from "@/convex/tables/dev";
import { eventTables } from "@/convex/tables/events";
import { identityTables } from "@/convex/tables/identity";
import { notificationTables } from "@/convex/tables/notifications";
import { uploadTables } from "@/convex/tables/uploads";
import { verificationTables } from "@/convex/tables/verification";

/** Convex database schema combining all application table groups. */
export default defineSchema({
  ...auditLogTables,
  ...identityTables,
  ...eventTables,
  ...checkoutTables,
  ...badgeTables,
  ...uploadTables,
  ...communicationTables,
  ...notificationTables,
  ...verificationTables,
  ...devTables,
});
