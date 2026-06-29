import { useEffect, useState } from "react";
import { useAction, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CardTitleSkeleton } from "@/components/dashboard/skeletons/shared";
import { LineSkeleton } from "@/components/line-skeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { toastError } from "@/lib/toast";
import { cn } from "@/lib/utils";

function StripeConnectCardSkeleton({ isOwner }: { isOwner: boolean }) {
  return (
    <Card>
      <CardHeader>
        <CardTitleSkeleton className="w-20" />
      </CardHeader>
      <CardContent>
        <Stack gap={4}>
          <LineSkeleton className="text-sm text-muted-foreground w-full max-w-lg" />
          <Skeleton className="h-5 w-32 rounded-4xl" />
          {isOwner ? (
            <Skeleton className="h-8 w-40 rounded-lg" />
          ) : (
            <LineSkeleton className="text-sm text-muted-foreground w-56" />
          )}
        </Stack>
      </CardContent>
    </Card>
  );
}

export function StripeConnectCard({
  orgId,
  isOwner,
}: {
  orgId: Id<"organizations">;
  isOwner: boolean;
}) {
  const connectStatus = useQuery(api.connect.status, { orgId });
  const createAccountLink = useAction(api.connectActions.createAccountLink);
  const refreshAccountStatus = useAction(api.connectActions.refreshAccountStatus);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("stripe") !== "return") return;

    void (async () => {
      try {
        await refreshAccountStatus({ orgId });
        toast.success("Stripe account updated");
      } catch (err) {
        toastError(err, "Could not refresh Stripe status");
      } finally {
        params.delete("stripe");
        const next = params.toString();
        window.history.replaceState({}, "", `${window.location.pathname}${next ? `?${next}` : ""}`);
      }
    })();
  }, [orgId, refreshAccountStatus]);

  async function connect() {
    setPending(true);
    try {
      const { url } = await createAccountLink({ orgId });
      window.location.href = url;
    } catch (err) {
      toastError(err, "Could not start Stripe onboarding");
      setPending(false);
    }
  }

  const isLoading = connectStatus === undefined;
  const connected = connectStatus?.connected === true;
  const paymentsEnabled = connectStatus?.paymentsEnabled === true;
  const setupComplete = paymentsEnabled;

  if (isLoading) return <StripeConnectCardSkeleton isOwner={isOwner} />;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Payments</CardTitle>
      </CardHeader>
      <CardContent>
        <Stack gap={4}>
          <Text variant="muted">
            Connect Stripe to sell paid tickets. Payments go directly to your Stripe account in NZD.
          </Text>

          {paymentsEnabled ? (
            <Row gap={2} className="items-center">
              <Badge variant="secondary">Payments enabled</Badge>
            </Row>
          ) : connected ? (
            <Row gap={2} className="items-center">
              <Badge variant="secondary">Finish setup</Badge>
            </Row>
          ) : (
            <Badge variant="outline">Not connected</Badge>
          )}

          {isOwner ? (
            <Row gap={2} className="flex-wrap">
              {!setupComplete ? (
                <Button onClick={connect} disabled={pending}>
                  {pending
                    ? "Redirecting…"
                    : connected
                      ? "Finish Stripe setup"
                      : "Connect with Stripe"}
                </Button>
              ) : (
                <a
                  href="https://dashboard.stripe.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(buttonVariants({ variant: "outline" }))}
                >
                  Manage on Stripe
                </a>
              )}
            </Row>
          ) : (
            <Text variant="muted">Only owners can manage payment settings.</Text>
          )}
        </Stack>
      </CardContent>
    </Card>
  );
}
