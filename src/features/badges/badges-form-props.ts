import type { ReactNode } from "react";
import type { Updater } from "@tanstack/react-form";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import type { BadgeConfig, BadgeSize } from "@/features/badges/badge-types";

/** Return the validation message for a field path, or `undefined` when valid. */
export type FieldIssueFn = (path: string) => string | undefined;

/** Report whether a field path currently has a validation issue. */
export type HasIssueFn = (path: string) => boolean;

/**
 * Form field paths for scalar badge config fields, badge size fields, and the
 * lines list.
 */
export type BadgeConfigFieldPath =
  | keyof Omit<BadgeConfig, "badge" | "lines">
  | `badge.${keyof BadgeSize}`
  | "lines";

/** Validation callbacks passed to badge settings rows. */
export type BadgesValidationProps = {
  fieldIssue: FieldIssueFn;
  hasIssue: HasIssueFn;
};

/** Narrow form API used by badge settings rows to bind a single field. */
export type BadgesFormApi = {
  setFieldValue(field: BadgeConfigFieldPath, updater: Updater<unknown>): void;
  AppField: (props: {
    name: BadgeConfigFieldPath;
    children: (field: {
      state: { value: unknown };
      handleBlur: () => void;
      handleChange: (value: unknown) => void;
    }) => ReactNode;
  }) => ReactNode;
};

/** Participant Field shape needed to list template variables in the badge line editor. */
export type ParticipantField = Pick<Doc<"participantFields">, "_id" | "label" | "key">;

/** A stored sponsor logo as returned by the badge template query. */
export type SponsorLogo = NonNullable<
  FunctionReturnType<typeof api.badges.getTemplate>
>["sponsorLogos"][number];
