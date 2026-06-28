import type { ReactNode } from "react";
import type { Updater } from "@tanstack/react-form";
import type { Id } from "@/convex/_generated/dataModel";
import type { BadgeConfig } from "./types";

export type FieldIssueFn = (path: string) => string | undefined;
export type HasIssueFn = (path: string) => boolean;

export type PrintablesValidationProps = {
  fieldIssue: FieldIssueFn;
  hasIssue: HasIssueFn;
};

export type PrintablesFormApi = {
  setFieldValue<TField extends keyof BadgeConfig>(
    field: TField,
    updater: Updater<BadgeConfig[TField]>,
  ): void;
  AppField: <K extends keyof BadgeConfig>(props: {
    name: K;
    children: (field: {
      state: { value: BadgeConfig[K] };
      handleBlur: () => void;
      handleChange: (value: BadgeConfig[K]) => void;
    }) => ReactNode;
  }) => ReactNode;
};

export type ParticipantField = { _id: Id<"participantFields">; label: string; key: string };
export type SponsorLogo = { storageId: Id<"_storage">; order: number; url: string };
