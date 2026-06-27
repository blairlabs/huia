import { createFileRoute, notFound, useNavigate } from "@tanstack/react-router";
import { z } from "zod";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { OrgSettingsSkeleton } from "@/components/dashboard/skeletons";
import { OrgBrandingCard } from "@/components/dashboard/org-branding-card";
import { OrgMembershipCard } from "@/components/dashboard/org-membership-card";
import { OrgDangerZoneCard } from "@/components/dashboard/org-danger-zone-card";
import { StripeConnectCard } from "@/components/dashboard/stripe-connect-card";
import { useOrg } from "@/lib/use-org";

const settingsTabs = ["general", "payments", "membership"] as const;
type SettingsTab = (typeof settingsTabs)[number];
const searchSchema = z.object({
  tab: z.enum(settingsTabs).optional().catch(undefined),
});

export const Route = createFileRoute("/dashboard/$org/settings")({
  validateSearch: searchSchema,
  component: OrgSettings,
});

function OrgSettings() {
  const { org, isOwner } = useOrg();
  const { tab } = Route.useSearch();
  const navigate = useNavigate();

  const isLoading = org === undefined;
  const isNotFound = org === null;

  if (isLoading) return <OrgSettingsSkeleton showDanger={org === undefined || isOwner} />;
  if (isNotFound) throw notFound();

  const currentOrg = org;
  const selectedTab = tab ?? "general";

  function selectTab(nextTab: SettingsTab) {
    navigate({
      to: "/dashboard/$org/settings",
      params: { org: currentOrg.slug },
      search: { tab: nextTab === "general" ? undefined : nextTab },
      replace: true,
    });
  }

  return (
    <Stack gap={6}>
      <Text variant="title">Settings</Text>

      <Tabs
        value={selectedTab}
        onValueChange={(value) => selectTab(value as SettingsTab)}
        className="gap-6"
      >
        <TabsList className="w-full justify-start overflow-x-auto">
          <TabsTrigger value="general">General</TabsTrigger>
          <TabsTrigger value="payments">Payments</TabsTrigger>
          <TabsTrigger value="membership">Membership</TabsTrigger>
        </TabsList>

        <TabsContent value="general">
          <Stack gap={6}>
            <OrgBrandingCard key={currentOrg._id} org={currentOrg} isOwner={isOwner} />
            {isOwner ? (
              <OrgDangerZoneCard
                orgId={currentOrg._id}
                onDeleted={() => navigate({ to: "/dashboard" })}
              />
            ) : null}
          </Stack>
        </TabsContent>

        <TabsContent value="payments">
          <StripeConnectCard orgId={currentOrg._id} isOwner={isOwner} />
        </TabsContent>

        <TabsContent value="membership">
          <OrgMembershipCard
            org={currentOrg}
            isOwner={isOwner}
            onLeft={() => navigate({ to: "/dashboard" })}
          />
        </TabsContent>
      </Tabs>
    </Stack>
  );
}
