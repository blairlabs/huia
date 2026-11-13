import {
  AlignCenterHorizontalIcon,
  AlignCenterIcon,
  AlignEndHorizontalIcon,
  AlignLeftIcon,
  AlignRightIcon,
  AlignStartHorizontalIcon,
} from "lucide-react";
import type {
  BadgeHorizontalAlignment,
  BadgeLineFontWeight,
  BadgeLinePosition,
} from "@/features/printables/printable-types";

export const HORIZONTAL_ALIGNMENTS: {
  value: BadgeHorizontalAlignment;
  label: string;
  textIcon: typeof AlignLeftIcon;
}[] = [
  { value: "left", label: "Left", textIcon: AlignLeftIcon },
  { value: "center", label: "Center", textIcon: AlignCenterIcon },
  { value: "right", label: "Right", textIcon: AlignRightIcon },
];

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

export function selectedHorizontalAlignment(value: BadgeHorizontalAlignment) {
  return (
    HORIZONTAL_ALIGNMENTS.find((alignment) => alignment.value === value) ?? HORIZONTAL_ALIGNMENTS[1]
  );
}

export function selectedLinePosition(value: BadgeLinePosition) {
  return LINE_POSITIONS.find((position) => position.value === value) ?? LINE_POSITIONS[1];
}
