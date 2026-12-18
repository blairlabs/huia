import { Link } from "@tanstack/react-router";
import { Stack } from "@/components/layout";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { AllowlistRefusal } from "@/shared/allowlist";

/** Allowlist denial refusal carrying the checked email, custom message and optional link. */
export type NotAllowlisted = Extract<AllowlistRefusal, { kind: "not-allowlisted" }>;

/** Show an allowlist denial with its message, optional external link and a way to change email. */
export function AllowlistRefusalNotice({
  refusal,
  onChangeEmail,
}: {
  refusal: NotAllowlisted;
  onChangeEmail: () => void;
}) {
  return (
    <Stack gap={3} className="step-enter">
      <Alert variant="warning">
        <AlertTitle>{refusal.email} isn't on the allowlist</AlertTitle>
        <AlertDescription className="whitespace-pre-line">{refusal.message}</AlertDescription>
      </Alert>
      {refusal.linkUrl ? (
        <Button
          size="lg"
          className="w-full"
          render={<Link to={refusal.linkUrl} target="_blank" rel="noreferrer" />}
        >
          Find out more
        </Button>
      ) : null}
      <Button variant="ghost" size="sm" onClick={onChangeEmail}>
        Use another email
      </Button>
    </Stack>
  );
}
