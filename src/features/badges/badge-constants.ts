import {
  AlignCenterHorizontalIcon,
  AlignEndHorizontalIcon,
  AlignStartHorizontalIcon,
} from "lucide-react";
import type { BadgeLineFontWeight, BadgeLinePosition } from "@/features/badges/badge-types";

type LinePositionOption = {
  value: BadgeLinePosition;
  label: string;
  icon: typeof AlignStartHorizontalIcon;
};

const MIDDLE_LINE_POSITION: LinePositionOption = {
  value: "middle",
  label: "Middle",
  icon: AlignCenterHorizontalIcon,
};

/**
 * Vertical badge line positions with their editor labels and icons, in top-to-bottom order.
 */
export const LINE_POSITIONS: LinePositionOption[] = [
  { value: "top", label: "Top", icon: AlignStartHorizontalIcon },
  MIDDLE_LINE_POSITION,
  { value: "bottom", label: "Bottom", icon: AlignEndHorizontalIcon },
];

/**
 * Supported badge line font weights with their editor labels and stroke preview widths.
 */
export const LINE_FONT_WEIGHTS: {
  value: BadgeLineFontWeight;
  label: string;
  strokeWidth: number;
  className?: string;
}[] = [
  { value: 400, label: "Regular", strokeWidth: 1.6, className: "opacity-60" },
  { value: 500, label: "Medium", strokeWidth: 1.9 },
  { value: 600, label: "Semibold", strokeWidth: 2.2 },
  { value: 700, label: "Bold", strokeWidth: 2.5 },
];

/**
 * Returns the editor option for a line position, falling back to middle for an unknown value.
 */
export function selectedLinePosition(value: BadgeLinePosition) {
  return LINE_POSITIONS.find((position) => position.value === value) ?? MIDDLE_LINE_POSITION;
}
