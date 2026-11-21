import { useRef } from "react";
import { ConvexError } from "convex/values";
import type { AltchaHandle } from "@/features/verification/altcha-widget";
import {
  VERIFICATION_CODE_REQUEST_PATH,
  verificationCodeRequestRefusedSchema,
  verificationCodeSentSchema,
  type VerificationCodeSent,
} from "@/shared/verification-code";

export type Verification = { verificationCode: string; verificationRequest: string };

async function sendVerificationCode(body: {
  eventSlug: string;
  email: string;
  altcha: string;
}): Promise<VerificationCodeSent> {
  const response = await fetch(VERIFICATION_CODE_REQUEST_PATH, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const refusal = verificationCodeRequestRefusedSchema.safeParse(
      await response.json().catch(() => null),
    );

    if (refusal.success) throw new ConvexError(refusal.data.message);

    throw new Error(`Verification code request failed with status ${response.status}`);
  }

  return verificationCodeSentSchema.parse(await response.json());
}

export function useVerificationCodeRequest(eventSlug: string) {
  const altchaRef = useRef<AltchaHandle>(null);

  async function requestCode(email: string): Promise<VerificationCodeSent> {
    const altcha = altchaRef.current;

    if (!altcha) throw new ConvexError("The spam check is still loading. Try again.");

    try {
      return await sendVerificationCode({ eventSlug, email, altcha: await altcha.solve() });
    } finally {
      altcha.reset();
    }
  }

  return { altchaRef, requestCode };
}
