import { TextMorph } from "torph/react";

export function PendingLabel({
  pending,
  label,
  pendingLabel,
}: {
  pending: boolean;
  label: string;
  pendingLabel: string;
}) {
  return (
    <TextMorph duration={250} ease="cubic-bezier(0.23, 1, 0.32, 1)" respectReducedMotion>
      {pending ? pendingLabel : label}
    </TextMorph>
  );
}
