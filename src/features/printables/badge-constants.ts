import {
  AlignCenterHorizontalIcon,
  AlignEndHorizontalIcon,
  AlignStartHorizontalIcon,
} from "lucide-react";
import type { BadgeLineFontWeight, BadgeLinePosition } from "@/features/printables/printable-types";

export const LINE_POSITIONS: {
  value: BadgeLinePosition;
  label: string;
  icon: typeof AlignStartHorizontalIcon;
}[] = [
  { value: "top", label: "Top", icon: AlignStartHorizontalIcon },
  { value: "middle", label: "Middle", icon: AlignCenterHorizontalIcon },
  { value: "bottom", label: "Bottom", icon: AlignEndHorizontalIcon },
];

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

export function selectedLinePosition(value: BadgeLinePosition) {
  return LINE_POSITIONS.find((position) => position.value === value) ?? LINE_POSITIONS[1];
}
