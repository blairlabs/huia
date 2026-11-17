import { useRef } from "react";
import { useAction } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "@/convex/_generated/api";
import type { AltchaHandle } from "@/features/verification/altcha-widget";

export function useVerificationCodeRequest(eventSlug: string) {
  const send = useAction(api.verificationCodeEmail.send);
  const altchaRef = useRef<AltchaHandle>(null);

  async function requestCode(email: string): Promise<string> {
    const altcha = altchaRef.current;

    if (!altcha) throw new ConvexError("The spam check is still loading. Try again.");

    try {
      const sent = await send({ eventSlug, email, altcha: await altcha.solve() });

      return sent.email;
    } finally {
      altcha.reset();
    }
  }

  return { altchaRef, requestCode };
}
