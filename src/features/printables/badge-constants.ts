import {
  AlignBoxBottomCenterIcon,
  AlignBoxMiddleCenterIcon,
  AlignBoxTopCenterIcon,
  TextAlignCenterIcon,
  TextAlignLeftIcon,
  TextAlignRightIcon,
} from "@hugeicons/core-free-icons";
import type {
  BadgeHorizontalAlignment,
  BadgeLineFontWeight,
  BadgeLinePosition,
} from "@/features/printables/printable-types";

export const HORIZONTAL_ALIGNMENTS: {
  value: BadgeHorizontalAlignment;
  label: string;
  textIcon: typeof TextAlignLeftIcon;
}[] = [
  { value: "left", label: "Left", textIcon: TextAlignLeftIcon },
  { value: "center", label: "Center", textIcon: TextAlignCenterIcon },
  { value: "right", label: "Right", textIcon: TextAlignRightIcon },
];

export const LINE_POSITIONS: {
  value: BadgeLinePosition;
  label: string;
  icon: typeof AlignBoxTopCenterIcon;
}[] = [
  { value: "top", label: "Top", icon: AlignBoxTopCenterIcon },
  { value: "middle", label: "Middle", icon: AlignBoxMiddleCenterIcon },
  { value: "bottom", label: "Bottom", icon: AlignBoxBottomCenterIcon },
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
