import geistRegular from "@fontsource/geist/files/geist-latin-400-normal.woff?url";
import geistMedium from "@fontsource/geist/files/geist-latin-500-normal.woff?url";
import geistSemibold from "@fontsource/geist/files/geist-latin-600-normal.woff?url";
import geistBold from "@fontsource/geist/files/geist-latin-700-normal.woff?url";
import geistLatinExtendedRegular from "@fontsource/geist/files/geist-latin-ext-400-normal.woff?url";
import geistLatinExtendedMedium from "@fontsource/geist/files/geist-latin-ext-500-normal.woff?url";
import geistLatinExtendedSemibold from "@fontsource/geist/files/geist-latin-ext-600-normal.woff?url";
import geistLatinExtendedBold from "@fontsource/geist/files/geist-latin-ext-700-normal.woff?url";
import geistMonoRegular from "@fontsource/geist-mono/files/geist-mono-latin-400-normal.woff?url";
import geistMonoMedium from "@fontsource/geist-mono/files/geist-mono-latin-500-normal.woff?url";
import geistMonoSemibold from "@fontsource/geist-mono/files/geist-mono-latin-600-normal.woff?url";
import geistMonoBold from "@fontsource/geist-mono/files/geist-mono-latin-700-normal.woff?url";
import geistMonoLatinExtendedRegular from "@fontsource/geist-mono/files/geist-mono-latin-ext-400-normal.woff?url";
import geistMonoLatinExtendedMedium from "@fontsource/geist-mono/files/geist-mono-latin-ext-500-normal.woff?url";
import geistMonoLatinExtendedSemibold from "@fontsource/geist-mono/files/geist-mono-latin-ext-600-normal.woff?url";
import geistMonoLatinExtendedBold from "@fontsource/geist-mono/files/geist-mono-latin-ext-700-normal.woff?url";
import geistSerifRegular from "@/features/badges/fonts/GeistSerif-Regular.woff2?url";
import notoArabicRegular from "@fontsource/noto-sans-arabic/files/noto-sans-arabic-arabic-400-normal.woff?url";
import notoArabicMedium from "@fontsource/noto-sans-arabic/files/noto-sans-arabic-arabic-500-normal.woff?url";
import notoArabicSemibold from "@fontsource/noto-sans-arabic/files/noto-sans-arabic-arabic-600-normal.woff?url";
import notoArabicBold from "@fontsource/noto-sans-arabic/files/noto-sans-arabic-arabic-700-normal.woff?url";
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
import type { BadgeLineFontWeight } from "@/shared/badge-config";

export type BadgeFontSources = Partial<Record<BadgeLineFontWeight, string>>;

export type BadgeFontDefinition = {
  family: string;
  weights: BadgeFontSources;
  latinExtendedWeights: BadgeFontSources;
};

export type BadgeFallbackFontDefinition = {
  family: string;
  weights: BadgeFontSources;
};

export const BADGE_FONT_FAMILIES = ["Geist", "Geist Mono", "Geist Serif"] as const;

export const BADGE_CJK_FONT_FAMILIES = ["Noto Sans SC", "Noto Sans JP", "Noto Sans KR"] as const;

export const BADGE_ARABIC_FONT_FAMILY = "Noto Sans Arabic";

export const BADGE_FALLBACK_FONT_FAMILIES = [
  ...BADGE_CJK_FONT_FAMILIES,
  BADGE_ARABIC_FONT_FAMILY,
] as const;

export function badgeLatinExtendedFontFamily(family: string): string {
  return `${family} Latin Extended`;
}

export const BADGE_FONTS: BadgeFontDefinition[] = [
  {
    family: "Geist",
    weights: { 400: geistRegular, 500: geistMedium, 600: geistSemibold, 700: geistBold },
    latinExtendedWeights: {
      400: geistLatinExtendedRegular,
      500: geistLatinExtendedMedium,
      600: geistLatinExtendedSemibold,
      700: geistLatinExtendedBold,
    },
  },
  {
    family: "Geist Mono",
    weights: {
      400: geistMonoRegular,
      500: geistMonoMedium,
      600: geistMonoSemibold,
      700: geistMonoBold,
    },
    latinExtendedWeights: {
      400: geistMonoLatinExtendedRegular,
      500: geistMonoLatinExtendedMedium,
      600: geistMonoLatinExtendedSemibold,
      700: geistMonoLatinExtendedBold,
    },
  },
  {
    family: "Geist Serif",
    weights: { 400: geistSerifRegular },
    latinExtendedWeights: { 400: geistSerifRegular },
  },
];

export const BADGE_CJK_FONTS: BadgeFallbackFontDefinition[] = [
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

export const BADGE_ARABIC_FONT: BadgeFallbackFontDefinition = {
  family: BADGE_ARABIC_FONT_FAMILY,
  weights: {
    400: notoArabicRegular,
    500: notoArabicMedium,
    600: notoArabicSemibold,
    700: notoArabicBold,
  },
};

export const BADGE_FALLBACK_FONTS: BadgeFallbackFontDefinition[] = [
  ...BADGE_CJK_FONTS,
  BADGE_ARABIC_FONT,
];

export const ALL_BADGE_FONTS = [...BADGE_FONTS, ...BADGE_FALLBACK_FONTS];

const BADGE_FONT_WEIGHTS = [400, 500, 600, 700] as const;

export function badgeFontWeights(family: string): BadgeLineFontWeight[] {
  const weights = ALL_BADGE_FONTS.find((font) => font.family === family)?.weights;

  if (!weights) return [...BADGE_FONT_WEIGHTS];

  return BADGE_FONT_WEIGHTS.filter((weight) => weights[weight] !== undefined);
}

export function closestBadgeFontWeight(
  family: string,
  weight: BadgeLineFontWeight,
): BadgeLineFontWeight {
  return badgeFontWeights(family).reduce((closest, candidate) =>
    Math.abs(candidate - weight) < Math.abs(closest - weight) ? candidate : closest,
  );
}
