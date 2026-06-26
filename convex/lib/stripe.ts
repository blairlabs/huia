import Stripe from "stripe";
import { ConvexError } from "convex/values";

export function getStripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new ConvexError("Stripe is not configured");
  return new Stripe(key, { apiVersion: "2026-06-24.dahlia", typescript: true });
}

export function getAppUrl(): string {
  const appUrl = process.env.APP_URL;
  if (!appUrl) throw new ConvexError("APP_URL is not configured");
  return appUrl.replace(/\/$/, "");
}
