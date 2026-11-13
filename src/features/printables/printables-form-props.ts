import type { ReactNode } from "react";
import type { Updater } from "@tanstack/react-form";
import type { Id } from "@/convex/_generated/dataModel";
import type { BadgeConfig, BadgeDimensions } from "@/features/printables/printable-types";

export type FieldIssueFn = (path: string) => string | undefined;

export type HasIssueFn = (path: string) => boolean;

export type BadgeConfigFieldPath =
  | keyof Omit<BadgeConfig, "badge" | "lines">
  | `badge.${keyof BadgeDimensions}`
  | "lines";

export type PrintablesValidationProps = {
  fieldIssue: FieldIssueFn;
  hasIssue: HasIssueFn;
};

export type PrintablesFormApi = {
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

export type ParticipantField = { _id: Id<"participantFields">; label: string; key: string };

export type SponsorLogo = { storageId: Id<"_storage">; order: number; url: string };
