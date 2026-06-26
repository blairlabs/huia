import { useEffect, useState } from "react";
import { useAction, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Row, Stack } from "@/components/layout";
import { Text } from "@/components/text";
import { cn } from "@/lib/utils";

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
        toast.error(err instanceof Error ? err.message : "Could not refresh Stripe status");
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
      toast.error(err instanceof Error ? err.message : "Could not start Stripe onboarding");
      setPending(false);
    }
  }

  const isLoading = connectStatus === undefined;
  const connected = connectStatus?.connected === true;
  const paymentsEnabled = connectStatus?.chargesEnabled === true;
  const setupComplete =
    connectStatus?.detailsSubmitted === true && connectStatus?.chargesEnabled === true;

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

          {isLoading ? (
            <Text variant="muted">Loading payment status…</Text>
          ) : paymentsEnabled ? (
            <Row gap={2} className="items-center">
              <Badge variant="secondary" className="bg-emerald-500/10 text-emerald-700">
                Payments enabled
              </Badge>
            </Row>
          ) : connected ? (
            <Row gap={2} className="items-center">
              <Badge variant="secondary" className="bg-amber-500/10 text-amber-800">
                Finish setup
              </Badge>
            </Row>
          ) : (
            <Badge variant="outline">Not connected</Badge>
          )}

          {isOwner ? (
            <Row gap={2} className="flex-wrap">
              {!setupComplete ? (
                <Button onClick={connect} disabled={pending || isLoading}>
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
