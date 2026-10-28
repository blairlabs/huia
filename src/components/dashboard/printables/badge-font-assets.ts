import ibmRegular from "@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff?url";
import ibmMedium from "@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-500-normal.woff?url";
import ibmSemibold from "@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff?url";
import ibmBold from "@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-700-normal.woff?url";
import interRegular from "@fontsource/inter/files/inter-latin-400-normal.woff?url";
import interMedium from "@fontsource/inter/files/inter-latin-500-normal.woff?url";
import interSemibold from "@fontsource/inter/files/inter-latin-600-normal.woff?url";
import interBold from "@fontsource/inter/files/inter-latin-700-normal.woff?url";
import latoRegular from "@fontsource/lato/files/lato-latin-400-normal.woff?url";
import latoBold from "@fontsource/lato/files/lato-latin-700-normal.woff?url";
import montserratRegular from "@fontsource/montserrat/files/montserrat-latin-400-normal.woff?url";
import montserratMedium from "@fontsource/montserrat/files/montserrat-latin-500-normal.woff?url";
import montserratSemibold from "@fontsource/montserrat/files/montserrat-latin-600-normal.woff?url";
import montserratBold from "@fontsource/montserrat/files/montserrat-latin-700-normal.woff?url";
import openSansRegular from "@fontsource/open-sans/files/open-sans-latin-400-normal.woff?url";
import openSansMedium from "@fontsource/open-sans/files/open-sans-latin-500-normal.woff?url";
import openSansSemibold from "@fontsource/open-sans/files/open-sans-latin-600-normal.woff?url";
import openSansBold from "@fontsource/open-sans/files/open-sans-latin-700-normal.woff?url";
import robotoRegular from "@fontsource/roboto/files/roboto-latin-400-normal.woff?url";
import robotoMedium from "@fontsource/roboto/files/roboto-latin-500-normal.woff?url";
import robotoSemibold from "@fontsource/roboto/files/roboto-latin-600-normal.woff?url";
import robotoBold from "@fontsource/roboto/files/roboto-latin-700-normal.woff?url";
import notoScRegular from "@fontsource/noto-sans-sc/files/noto-sans-sc-chinese-simplified-400-normal.woff?url";
import notoScMedium from "@fontsource/noto-sans-sc/files/noto-sans-sc-chinese-simplified-500-normal.woff?url";
import notoScSemibold from "@fontsource/noto-sans-sc/files/noto-sans-sc-chinese-simplified-600-normal.woff?url";
import notoScBold from "@fontsource/noto-sans-sc/files/noto-sans-sc-chinese-simplified-700-normal.woff?url";
import notoJpRegular from "@fontsource/noto-sans-jp/files/noto-sans-jp-japanese-400-normal.woff?url";
import notoJpMedium from "@fontsource/noto-sans-jp/files/noto-sans-jp-japanese-500-normal.woff?url";
import notoJpSemibold from "@fontsource/noto-sans-jp/files/noto-sans-jp-japanese-600-normal.woff?url";
import notoJpBold from "@fontsource/noto-sans-jp/files/noto-sans-jp-japanese-700-normal.woff?url";
import notoKrRegular from "@fontsource/noto-sans-kr/files/noto-sans-kr-korean-400-normal.woff?url";
import notoKrMedium from "@fontsource/noto-sans-kr/files/noto-sans-kr-korean-500-normal.woff?url";
import notoKrSemibold from "@fontsource/noto-sans-kr/files/noto-sans-kr-korean-600-normal.woff?url";
import notoKrBold from "@fontsource/noto-sans-kr/files/noto-sans-kr-korean-700-normal.woff?url";

export type BadgeFontWeight = 400 | 500 | 600 | 700;

export type BadgeFontDefinition = {
  family: string;
  /** Only weights with a distinct face; Lato ships 400 and 700 alone. */
  weights: Partial<Record<BadgeFontWeight, string>>;
};

export const BADGE_FONT_FAMILIES = [
  "IBM Plex Sans",
  "Inter",
  "Roboto",
  "Open Sans",
  "Lato",
  "Montserrat",
] as const;

export const BADGE_CJK_FONT_FAMILIES = ["Noto Sans SC", "Noto Sans JP", "Noto Sans KR"] as const;

const BADGE_FONTS: BadgeFontDefinition[] = [
  {
    family: "IBM Plex Sans",
    weights: { 400: ibmRegular, 500: ibmMedium, 600: ibmSemibold, 700: ibmBold },
  },
  {
    family: "Inter",
    weights: { 400: interRegular, 500: interMedium, 600: interSemibold, 700: interBold },
  },
  {
    family: "Roboto",
    weights: { 400: robotoRegular, 500: robotoMedium, 600: robotoSemibold, 700: robotoBold },
  },
  {
    family: "Open Sans",
    weights: {
      400: openSansRegular,
      500: openSansMedium,
      600: openSansSemibold,
      700: openSansBold,
    },
  },
  {
    family: "Lato",
    weights: { 400: latoRegular, 700: latoBold },
  },
  {
    family: "Montserrat",
    weights: {
      400: montserratRegular,
      500: montserratMedium,
      600: montserratSemibold,
      700: montserratBold,
    },
  },
];

const BADGE_CJK_FONTS: BadgeFontDefinition[] = [
  {
    family: "Noto Sans SC",
    weights: { 400: notoScRegular, 500: notoScMedium, 600: notoScSemibold, 700: notoScBold },
  },
  {
    family: "Noto Sans JP",
    weights: { 400: notoJpRegular, 500: notoJpMedium, 600: notoJpSemibold, 700: notoJpBold },
  },
  {
    family: "Noto Sans KR",
    weights: { 400: notoKrRegular, 500: notoKrMedium, 600: notoKrSemibold, 700: notoKrBold },
  },
];

export const ALL_BADGE_FONTS = [...BADGE_FONTS, ...BADGE_CJK_FONTS];

/** Weights the family has a distinct face for, ascending. Falls back to all four. */
export function badgeFontWeights(family: string): BadgeFontWeight[] {
  const weights = ALL_BADGE_FONTS.find((font) => font.family === family)?.weights;
  if (!weights) return [400, 500, 600, 700];
  return Object.keys(weights)
    .map(Number)
    .sort((a, b) => a - b) as BadgeFontWeight[];
}

/** Nearest weight the family supports, so switching family never leaves a dead selection. */
export function closestBadgeFontWeight(family: string, weight: BadgeFontWeight): BadgeFontWeight {
  return badgeFontWeights(family).reduce((closest, candidate) =>
    Math.abs(candidate - weight) < Math.abs(closest - weight) ? candidate : closest,
  );
}
