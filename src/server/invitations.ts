import { createServerFn } from "@tanstack/react-start";
import { WorkOS } from "@workos-inc/node";
import { z } from "zod";
import { serverEnv } from "@/lib/server-env";

const inviteSchema = z.object({
  email: z.string().email(),
  workosOrgId: z.string().min(1),
});

/**
 * Invite a collaborator to an organisation via the WorkOS Invitation API.
 * If the address has no account, WorkOS prompts them to sign up and join.
 * The resulting membership is mirrored into Convex by the WorkOS webhook.
 */
export const inviteMember = createServerFn({ method: "POST" })
  .validator((data: unknown) => inviteSchema.parse(data))
  .handler(async ({ data }) => {
    if (data.workosOrgId.startsWith("local_")) {
      throw new Error(
        "This organisation is not yet provisioned in WorkOS; invitations require WorkOS organisation sync.",
      );
    }
    const workos = new WorkOS(serverEnv.WORKOS_API_KEY);
    await workos.userManagement.sendInvitation({
      email: data.email,
      organizationId: data.workosOrgId,
    });
    return { ok: true };
  });
